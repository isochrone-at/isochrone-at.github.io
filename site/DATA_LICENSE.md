# Timetable data: source and licence

The timetable files in `site/data/` (in the published site: `data/`) are derived from timetable data of other parties.
They are **not** covered by any licence of the code in this repository.

## Austria

- **Source:** Mobilitätsverbünde Österreich OG, https://data.mobilitaetsverbuende.at
  (GTFS data sets "Fahrplandaten" of the Austrian transport associations and
  railway undertakings, timetable year 2027).
- **Copyright:** © Mobilitätsverbünde Österreich OG and the respective data owners.
- **Licence:** the data is licensed under the "Datenlizenz Mobilitätsverbünde
  Österreich" (licence agreement v1.1, June 2022). Text:
  [German](https://data.mobilitaetsverbuende.at/api/public/v1/licenses/1/versions/2/files/de),
  [German/English](https://data.mobilitaetsverbuende.at/api/public/v1/licenses/1/versions/2/files/en);
  also shown with every data set on https://data.mobilitaetsverbuende.at.
- **Changes:** the licensed material was modified. The GTFS files were converted
  by `build/convert.py` into a compact binary timetable (stations merged,
  times rounded to 10 s, trips of neighbouring feeds joined or de-duplicated,
  route geometry simplified). The original GTFS files are not part of this
  repository.
- **Disclaimer:** the licensor provides the data as is, without any warranty,
  and is not liable for any damage arising from its use (section 5 of the
  licence agreement). The same holds for the converted files here. The
  licensor is not connected with this project and does not endorse it.
- **If you pass these files on,** in original or modified form, you must keep
  the notices above and comply with the licence agreement yourself
  (section 3 (a)), and you may not impose terms that prevent recipients from
  complying with it.

## Other sources contained in the same files

| Region | Source | Licence |
|---|---|---|
| Bavaria (border strip) | gtfs.de, based on DELFI e.V. data | CC BY 4.0 |
| South Tyrol | Open Data Hub / STA – Südtiroler Transportstrukturen AG | as published at opendatahub.com |
| Czechia | CZPTT (rail) and JDF (bus) converted feeds, motis.obehy.cz | CC0 |
| Slovakia, rail | ŽSR, via data.slovensko.sk | as published there |
| Bratislava city | Dopravný podnik Bratislava (DPB) | CC BY 4.0 |
| Bratislava region | IDS BK open data, idsbk.sk | no licence stated by the publisher |
| Switzerland and Liechtenstein | opentransportdata.swiss (Open data platform mobility Switzerland) | terms of use at opentransportdata.swiss/en/terms-of-use |

All of these were modified in the same way as described above.
