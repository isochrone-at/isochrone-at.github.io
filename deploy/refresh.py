#!/usr/bin/env python3
"""Download GTFS feeds, rebuild the site data, check it, and install it."""

import argparse
import fcntl
import http.client
import json
import os
import shutil
import subprocess
import sys
import time
import traceback
import urllib.error
import urllib.parse
import urllib.request
import zipfile
from datetime import datetime, timedelta, timezone
from pathlib import Path


FEEDS = (
    ("de", "https://download.gtfs.de/germany/free/latest.zip", "de:{path}"),
    ("sta", "https://gtfs.api.opendatahub.com/v1/dataset/sta-time-tables/raw", "sta:{path}"),
    ("czr", "https://motis.obehy.cz/get-feeds/cz-czptt-gtfs.zip", "czr:{path}:all"),
    ("skr", "https://data.slovensko.sk/download?id=65f12583-ddfc-4363-a82f-371cf62dd4ec", "skr:{path}:all"),
    ("czb", "https://motis.obehy.cz/get-feeds/cz-jdf-filtered-gtfs.zip", "czb:{path}:strip"),
    ("skba", "https://www.arcgis.com/sharing/rest/content/items/aba12fd2cbac4843bc7406151bc66106/data", "skba:{path}:strip"),
    ("skreg", "https://bidsk.maps.arcgis.com/sharing/rest/content/items/5d604594faec4147b37a37adf9a94da5/data", "skreg:{path}:strip"),
    # Switzerland and Liechtenstein; {ty} is the timetable year (see feed_url).
    ("ch", "https://data.opentransportdata.swiss/dataset/timetable-{ty}-gtfs2020/permalink", "ch:{path}:railall:50"),
)


def feed_url(url, today=None):
    """Fill in the timetable year: it starts in mid-December of the year before."""
    today = today or datetime.now(timezone.utc)
    year = today.year + 1 if (today.month, today.day) >= (12, 10) else today.year
    return url.replace("{ty}", str(year))
AUSTRIAN_IDS = (52, 53, 54, 55, 56, 57, 58, 66, 69)
REQUIRED_ZIP_MEMBERS = {"stops.txt", "routes.txt", "trips.txt", "stop_times.txt"}
TOKEN_URL = "https://user.mobilitaetsverbuende.at/auth/realms/dbp-public/protocol/openid-connect/token"
DATA_API = "https://data.mobilitaetsverbuende.at/api/public/v1/data-sets"
USER_AGENT = "isochrone-refresh/1.0"


class RefreshError(Exception):
    """An expected download or API error."""


class SafeRedirectHandler(urllib.request.HTTPRedirectHandler):
    """Never carry Authorization headers across a host change."""

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        redirected = super().redirect_request(req, fp, code, msg, headers, newurl)
        if redirected is not None:
            old_host = urllib.parse.urlsplit(req.full_url).netloc.lower()
            new_host = urllib.parse.urlsplit(newurl).netloc.lower()
            if old_host != new_host:
                redirected.headers.pop("Authorization", None)
                redirected.headers.pop("authorization", None)
                redirected.unredirected_hdrs.pop("Authorization", None)
                redirected.unredirected_hdrs.pop("authorization", None)
        return redirected


def utc_now():
    return datetime.now(timezone.utc)


def iso_now():
    return utc_now().isoformat(timespec="seconds")


class Logger:
    """Timestamped logging to stdout and the current refresh log."""

    def __init__(self, root):
        self.root = Path(root)
        self.log_dir = self.root / "logs"
        self.log_dir.mkdir(parents=True, exist_ok=True)
        stamp = utc_now().strftime("%Y%m%d-%H%M%S")
        self.path = self.log_dir / ("refresh-" + stamp + ".log")
        self.stream = self.path.open("a", encoding="utf-8")

    def log(self, message, level="INFO"):
        for line in str(message).splitlines() or [""]:
            text = "%s %s %s" % (utc_now().isoformat(timespec="seconds"), level, line)
            print(text, flush=True)
            self.stream.write(text + "\n")
            self.stream.flush()

    def info(self, message):
        self.log(message, "INFO")

    def warning(self, message):
        self.log(message, "WARNING")

    def error(self, message):
        self.log(message, "ERROR")

    def close(self):
        self.stream.close()

    def prune(self):
        logs = sorted(self.log_dir.glob("refresh-*.log"), key=lambda p: p.name, reverse=True)
        for old in logs[12:]:
            try:
                old.unlink()
            except FileNotFoundError:
                pass


def parse_env_file(path):
    """Read KEY=VALUE lines, returning an empty mapping if the file is absent."""
    path = Path(path).expanduser()
    try:
        lines = path.read_text(encoding="utf-8").splitlines()
    except FileNotFoundError:
        return {}
    values = {}
    for raw in lines:
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        key = key.strip()
        value = value.strip()
        if len(value) >= 2 and value[0] == value[-1] and value[0] in "'\"":
            value = value[1:-1]
        values[key] = value
    return values


def load_credentials():
    path = Path(os.environ.get("MVO_ENV_FILE", "~/.config/isochrone/mvo.env")).expanduser()
    values = parse_env_file(path)
    username = values.get("MVO_USERNAME")
    password = values.get("MVO_PASSWORD")
    if not username or not password:
        return None
    return username, password


def urlopen(request):
    opener = urllib.request.build_opener(SafeRedirectHandler())
    return opener.open(request, timeout=120)


def get_token(credentials):
    """Obtain a token without ever including credentials in an error message."""
    username, password = credentials
    form = urllib.parse.urlencode({
        "client_id": "dbp-public-ui",
        "grant_type": "password",
        "scope": "openid",
        "username": username,
        "password": password,
    }).encode("utf-8")
    request = urllib.request.Request(TOKEN_URL, data=form, method="POST", headers={
        "User-Agent": USER_AGENT,
        "Content-Type": "application/x-www-form-urlencoded",
        "Accept": "application/json",
    })
    try:
        with urlopen(request) as response:
            payload = json.load(response)
    except urllib.error.HTTPError as exc:
        raise RefreshError("token request failed with HTTP status %s" % exc.code)
    except (urllib.error.URLError, TimeoutError, OSError, ValueError) as exc:
        raise RefreshError("token request failed: %s" % type(exc).__name__)
    token = payload.get("access_token") if isinstance(payload, dict) else None
    if not isinstance(token, str) or not token:
        raise RefreshError("token response did not contain an access token")
    return token


def api_json(url, token):
    request = urllib.request.Request(url, headers={
        "User-Agent": USER_AGENT,
        "Authorization": "Bearer " + token,
        "Accept": "application/json",
    })
    with urlopen(request) as response:
        return json.load(response)


def choose_austrian_versions(data_sets):
    """Return feed name to (id, year, originalName) for the highest active year."""
    wanted = {str(feed_id): "at%d" % feed_id for feed_id in AUSTRIAN_IDS}
    chosen = {}
    for data_set in data_sets if isinstance(data_sets, list) else []:
        if not isinstance(data_set, dict):
            continue
        feed_name = wanted.get(str(data_set.get("id")))
        if feed_name is None:
            continue
        candidates = []
        for version in data_set.get("activeVersions") or []:
            if not isinstance(version, dict) or not version.get("active"):
                continue
            details = version.get("dataSetVersion") or {}
            if details.get("deleted"):
                continue
            original = (details.get("file") or {}).get("originalName")
            try:
                year = str(int(version["year"]))
            except (KeyError, TypeError, ValueError):
                continue
            if not original:
                continue
            candidates.append((int(year), original))
        if candidates:
            year, original = max(candidates)
            chosen[feed_name] = (str(data_set["id"]), str(year), original)
    return chosen


def validate_zip(path, existing=None, shrink_check=False):
    """Return None for a usable GTFS zip, otherwise a short validation error."""
    path = Path(path)
    try:
        size = path.stat().st_size
    except OSError as exc:
        return str(exc)
    if size < 100 * 1024:
        return "file is smaller than 100 kB"
    if shrink_check and existing is not None:
        try:
            old_size = Path(existing).stat().st_size
        except FileNotFoundError:
            old_size = 0
        if old_size and size < old_size * 0.5:
            return "file is smaller than 50% of the existing feed"
    try:
        with zipfile.ZipFile(path) as archive:
            names = set(archive.namelist())
            missing = sorted(REQUIRED_ZIP_MEMBERS - names)
            if missing:
                return "missing top-level GTFS files: " + ", ".join(missing)
            bad_member = archive.testzip()
            if bad_member is not None:
                return "CRC check failed for " + bad_member
    except (OSError, zipfile.BadZipFile, zipfile.LargeZipFile,
            RuntimeError, NotImplementedError) as exc:
        return "invalid zip: %s" % exc
    return None


def save_state(path, state):
    """Atomically write feed download metadata."""
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_name(path.name + ".tmp")
    with temporary.open("w", encoding="utf-8") as stream:
        json.dump(state, stream, indent=2, sort_keys=True)
        stream.write("\n")
        stream.flush()
        os.fsync(stream.fileno())
    os.replace(str(temporary), str(path))


def load_state(path):
    try:
        value = json.loads(Path(path).read_text(encoding="utf-8"))
        return value if isinstance(value, dict) else {}
    except (FileNotFoundError, OSError, ValueError):
        return {}


class TokenExpired(Exception):
    """Internal signal used to renew an expired Austrian bearer token once."""


def download_one(name, url, target, state, state_path, logger,
                 token=None, original_name=None):
    """Download and validate one feed; return True only after installation."""
    target = Path(target)
    target.parent.mkdir(parents=True, exist_ok=True)
    partial = target.with_name(target.name + ".part")
    for attempt in range(1, 4):
        headers = {"User-Agent": USER_AGENT}
        if token is not None:
            headers["Authorization"] = "Bearer " + token
        request = urllib.request.Request(url, headers=headers)
        try:
            with urlopen(request) as response, partial.open("wb") as output:
                while True:
                    chunk = response.read(1024 * 1024)
                    if not chunk:
                        break
                    output.write(chunk)
            error = validate_zip(
                partial,
                existing=target,
                shrink_check=name == "de" or name.startswith("at"),
            )
            if error is not None:
                raise RefreshError(error)
            os.replace(str(partial), str(target))
            entry = {"downloaded": iso_now(), "size": target.stat().st_size}
            if original_name is not None:
                entry["original_name"] = original_name
            state[name] = entry
            save_state(state_path, state)
            logger.info("downloaded %s (%d bytes)" % (name, entry["size"]))
            return True
        except urllib.error.HTTPError as exc:
            error = "HTTP status %s" % exc.code
            if exc.code == 401 and token is not None:
                try:
                    partial.unlink()
                except FileNotFoundError:
                    pass
                logger.warning("%s download failed: %s" % (name, error))
                raise TokenExpired()
        except (urllib.error.URLError, TimeoutError, OSError,
                http.client.HTTPException, RefreshError) as exc:
            error = str(exc)
            if isinstance(exc, urllib.error.URLError):
                error = type(exc.reason).__name__
        try:
            partial.unlink()
        except FileNotFoundError:
            pass
        logger.warning("%s download attempt %d/3 failed: %s" % (name, attempt, error))
        if attempt < 3:
            time.sleep(30)
    logger.warning("keeping existing feed for %s" % name)
    return False


def download_extras(root, selected, state, state_path, logger):
    for name, url, _extra in FEEDS:
        if selected is not None and name not in selected:
            continue
        logger.info("downloading extra feed %s" % name)
        download_one(name, feed_url(url), root / "feeds" / "ext" / (name + ".zip"),
                     state, state_path, logger)


def download_austrian_with_retry(root, selected, state, state_path, logger):
    """Austrian downloads with one token renewal and retry after HTTP 401."""
    credentials = load_credentials()
    if credentials is None:
        logger.info("Austrian credentials not found, keeping existing Austrian feeds")
        return
    try:
        token = get_token(credentials)
        data_sets = api_json(DATA_API + "?tagFilterModeInclusive=true", token)
    except (RefreshError, urllib.error.HTTPError, urllib.error.URLError,
            TimeoutError, OSError, ValueError) as exc:
        if isinstance(exc, urllib.error.HTTPError):
            detail = "HTTP status %s" % exc.code
        elif isinstance(exc, RefreshError):
            detail = str(exc)
        else:
            detail = type(exc).__name__
        logger.warning("Austrian feed update failed: %s; keeping existing Austrian feeds" % detail)
        return
    versions = choose_austrian_versions(data_sets)
    for feed_id in AUSTRIAN_IDS:
        name = "at%d" % feed_id
        if selected is not None and name not in selected:
            continue
        choice = versions.get(name)
        if choice is None:
            logger.warning("no active version found for %s; keeping existing feed" % name)
            continue
        data_set_id, year, original_name = choice
        target = root / "feeds" / "at" / (name + ".zip")
        old = state.get(name) or {}
        if old.get("original_name") == original_name and target.is_file():
            logger.info("%s unchanged" % name)
            continue
        url = "%s/%s/%s/file" % (DATA_API, data_set_id, urllib.parse.quote(year))
        for retry in range(2):
            logger.info("downloading Austrian feed %s" % name)
            try:
                download_one(name, url, target, state, state_path, logger,
                             token=token, original_name=original_name)
                break
            except TokenExpired:
                if retry:
                    logger.warning("%s failed again after token renewal" % name)
                    break
                logger.info("renewing expired Austrian token")
                try:
                    token = get_token(credentials)
                except RefreshError as exc:
                    logger.warning("token renewal failed: %s; keeping existing Austrian feeds" % exc)
                    break


def build_command(root):
    """Build convert.py arguments with extra feeds in the required order."""
    command = ["nice", "-n", "19", sys.executable, "build/convert.py",
               "--gtfs", "feeds/at", "--out", "work/out",
               "--borders", "data/borders/countries-10m.json"]
    for name, _url, pattern in FEEDS:
        relative = "feeds/ext/%s.zip" % name
        command.extend(["--extra", pattern.format(path=relative)])
    return command


def required_feed_paths(root):
    paths = [root / "feeds" / "at" / ("at%d.zip" % feed_id) for feed_id in AUSTRIAN_IDS]
    paths.extend(root / "feeds" / "ext" / (name + ".zip") for name, _url, _extra in FEEDS)
    return paths


def run_build(root, logger):
    missing = [str(path.relative_to(root)) for path in required_feed_paths(root) if not path.is_file()]
    if missing:
        logger.error("missing feed files:\n" + "\n".join(missing))
        return False
    output = root / "work" / "out"
    if output.exists():
        shutil.rmtree(str(output))
    output.parent.mkdir(parents=True, exist_ok=True)
    log_path = root / "logs" / "convert-last.log"
    started = time.monotonic()
    with log_path.open("wb") as log_file:
        try:
            result = subprocess.run(build_command(root), cwd=str(root),
                                    stdout=log_file, stderr=subprocess.STDOUT,
                                    timeout=6 * 60 * 60, check=False)
            failed = result.returncode != 0
            detail = "exit status %s" % result.returncode
        except subprocess.TimeoutExpired:
            failed = True
            detail = "timeout after 6 hours"
    elapsed = (time.monotonic() - started) / 60.0
    logger.info("build elapsed %.1f minutes" % elapsed)
    if failed:
        try:
            lines = log_path.read_text(encoding="utf-8", errors="replace").splitlines()
            tail = "\n".join(lines[-15:])
        except OSError as exc:
            tail = str(exc)
        logger.error("build failed (%s); last 15 log lines:\n%s" % (detail, tail))
        return False
    return True


def read_meta(directory):
    with (Path(directory) / "meta.json").open("r", encoding="utf-8") as stream:
        return json.load(stream)


def check_output(output, live, today=None):
    """Return a list of output/check errors; an empty list means it is safe."""
    output = Path(output)
    live = Path(live)
    errors = []
    try:
        meta = read_meta(output)
    except (OSError, ValueError) as exc:
        return ["cannot parse work/out/meta.json: %s" % exc]
    if not isinstance(meta, dict):
        return ["work/out/meta.json is not a JSON object"]
    for key in ("n_stations", "n_trips", "n_days"):
        if not isinstance(meta.get(key), int) or isinstance(meta.get(key), bool):
            errors.append("meta.json %s is not an integer" % key)
    date_start = meta.get("date_start")
    try:
        if not isinstance(date_start, str):
            raise ValueError("not a string")
        start = datetime.strptime(date_start, "%Y-%m-%d").date()
    except ValueError as exc:
        errors.append("meta.json date_start is not YYYY-MM-DD: %s" % exc)
        start = None
    if start is not None and isinstance(meta.get("n_days"), int) and not isinstance(meta.get("n_days"), bool):
        if meta["n_days"] <= 0:
            errors.append("meta.json n_days is not positive")
        else:
            current = today or utc_now().date()
            if not start <= current < start + timedelta(days=meta["n_days"]):
                errors.append("today (%s) is outside [%s, %s)" % (
                    current, start, start + timedelta(days=meta["n_days"])))
    live_meta = None
    if (live / "meta.json").is_file():
        try:
            live_meta = read_meta(live)
        except (OSError, ValueError) as exc:
            errors.append("cannot parse live meta.json: %s" % exc)
        if not isinstance(live_meta, dict):
            errors.append("live meta.json is not a JSON object")
            live_meta = None
    if live_meta is not None:
        for key, fraction in (("n_stations", 0.9), ("n_trips", 0.8)):
            if isinstance(meta.get(key), int) and isinstance(live_meta.get(key), int):
                if meta[key] < fraction * live_meta[key]:
                    errors.append("%s dropped from %s to %s" % (key, live_meta[key], meta[key]))
        try:
            live_files = {entry.name for entry in live.iterdir() if entry.name != "pack.json"}
        except OSError as exc:
            errors.append("cannot list live directory: %s" % exc)
            live_files = set()
        for name in sorted(live_files - {entry.name for entry in output.iterdir()}):
            errors.append("live file is missing from output: " + name)
    try:
        output_entries = list(output.iterdir())
    except OSError as exc:
        errors.append("cannot list output directory: %s" % exc)
        output_entries = []
    for entry in output_entries:
        if entry.name == "pack.json":
            continue
        if not entry.is_file():
            errors.append("output entry is not a file: " + entry.name)
            continue
        if entry.stat().st_size == 0:
            errors.append("output file has size 0: " + entry.name)
    return errors


def swap_output(output, live):
    """Copy and atomically rename a checked output tree into the live location."""
    output = Path(output)
    live = Path(live)
    new = live.with_name(live.name + ".new")
    old = live.with_name(live.name + ".old")
    pack = output / "pack.json"
    if pack.exists():
        pack.unlink()
    if new.exists():
        shutil.rmtree(str(new))
    if old.exists():
        shutil.rmtree(str(old))
    live.parent.mkdir(parents=True, exist_ok=True)
    shutil.copytree(str(output), str(new))
    had_live = live.exists()
    if had_live:
        os.replace(str(live), str(old))
    try:
        os.replace(str(new), str(live))
    except Exception:
        if had_live and old.exists() and not live.exists():
            os.replace(str(old), str(live))
        raise
    if old.exists():
        shutil.rmtree(str(old))


def install_output(output, live, logger):
    swap_output(output, live)
    meta = read_meta(live)
    files = [entry for entry in live.iterdir() if entry.is_file()]
    logger.info("INSTALLED: stations=%s, trips=%s, date_start=%s, files=%d, bytes=%d" % (
        meta["n_stations"], meta["n_trips"], meta["date_start"], len(files),
        sum(entry.stat().st_size for entry in files)))


def acquire_lock(root):
    path = Path(root) / "refresh.lock"
    stream = path.open("a+")
    try:
        fcntl.flock(stream.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError:
        stream.close()
        return None
    return stream


def parse_args(argv=None):
    default_root = Path(__file__).resolve().parent.parent
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=default_root)
    parser.add_argument("--site-data", type=Path, default=Path.home() / "isochrone-site" / "data")
    parser.add_argument("--only", help="comma-separated feed names to download")
    parser.add_argument("--no-download", action="store_true")
    parser.add_argument("--no-austria", action="store_true")
    parser.add_argument("--no-build", action="store_true")
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args(argv)
    valid = {name for name, _url, _extra in FEEDS} | {"at%d" % i for i in AUSTRIAN_IDS}
    if args.only is None:
        args.selected = None
    else:
        args.selected = {name.strip() for name in args.only.split(",") if name.strip()}
        unknown = sorted(args.selected - valid)
        if unknown:
            parser.error("unknown feed names: " + ", ".join(unknown))
    return args


def perform(args, logger):
    root = args.root.expanduser().resolve()
    for directory in (root / "feeds" / "at", root / "feeds" / "ext"):
        directory.mkdir(parents=True, exist_ok=True)
    state_path = root / "feeds" / "state.json"
    state = load_state(state_path)
    if not args.no_download:
        if not args.no_austria:
            download_austrian_with_retry(root, args.selected, state, state_path, logger)
        download_extras(root, args.selected, state, state_path, logger)
        save_state(state_path, state)
    if args.no_build:
        logger.info("downloads complete; build skipped")
        return 0
    if not run_build(root, logger):
        return 2
    output = root / "work" / "out"
    errors = check_output(output, args.site_data.expanduser())
    if errors:
        logger.error("output checks failed:\n" + "\n".join(errors))
        return 2
    logger.info("output checks passed")
    if args.dry_run:
        logger.info("dry run; live data not changed")
        return 0
    install_output(output, args.site_data.expanduser(), logger)
    return 0


def main(argv=None):
    args = parse_args(argv)
    logger = None
    lock_stream = None
    try:
        root = args.root.expanduser().resolve()
        root.mkdir(parents=True, exist_ok=True)
        logger = Logger(root)
        logger.prune()
        lock_stream = acquire_lock(root)
        if lock_stream is None:
            logger.error("another refresh is running (refresh.lock is locked)")
            return 3
        return perform(args, logger)
    except Exception:
        if logger is not None:
            logger.error("unexpected error:\n" + traceback.format_exc())
        else:
            print(traceback.format_exc(), file=sys.stderr)
        return 1
    finally:
        if lock_stream is not None:
            lock_stream.close()
        if logger is not None:
            logger.close()


if __name__ == "__main__":
    sys.exit(main())
