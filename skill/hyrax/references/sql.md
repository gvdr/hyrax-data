# HYRAX in SQL

DuckDB reads the tables from the site, without a download: the command line, or `duckdb` in R, Python or Julia.

```sql
INSTALL httpfs; LOAD httpfs;
CREATE VIEW links_all AS FROM read_parquet('https://gvdr.github.io/hyrax-data/data/metaweb/links.parquet');
CREATE VIEW taxa AS FROM read_parquet('https://gvdr.github.io/hyrax-data/data/metaweb/taxa.parquet');
CREATE VIEW sources AS FROM read_parquet('https://gvdr.github.io/hyrax-data/data/metaweb/sources.parquet');
CREATE VIEW interactions AS FROM read_parquet('https://gvdr.github.io/hyrax-data/data/metaweb/interactions.parquet');

-- the safe default: no model predictions, and no network counted twice
CREATE VIEW links AS
SELECT * FROM links_all
WHERE NOT inferred AND evidence <> 'inferred_model'
  AND stage_id <> 'mut_poll_global_compilations_wol_families';
```

Say in the answer that you left these out. The pooled dataset holds networks beyond the ones published on their own, so to study families keep it and drop `stage_id LIKE 'mut_poll_wol_m_pl_%'` instead.

## Columns

- `links`: one row per link of one dataset. `a`, `b` (taxon ids, `mid` in `taxa`), `interaction` (nine types), `type_basis`, `evidence`, `certainty`, `layer`, `age_ma`, `stage_id` (the dataset), `licence_basis`, `a_scope`, `b_scope`.
- `taxa`: `mid`, `accepted_name`, `rank`, `kingdom` to `genus`, `merged` (matched across datasets), `names`.
- `sources`: `stage_id`, `title`, `citation`, `source_url`, `licence`, `basis`.
- `interactions`: one row per pair of taxa, type and layer across datasets, with `n_sources_not_inferred` and `strongest_evidence`.

Names are Latin, with a space: `Apis mellifera`. A taxon can be recorded at genus or family as well: search `genus` and `family` too, and report those rows apart.

## Partners of a taxon, with the evidence

```sql
SELECT p.accepted_name AS plant, l.interaction, l.evidence, l.layer,
       count(*) AS links, count(DISTINCT l.stage_id) AS datasets
FROM links l
JOIN taxa t ON t.mid = l.a
JOIN taxa p ON p.mid = l.b
WHERE t.accepted_name = 'Apis mellifera'
  AND l.a_scope = 'taxon' AND l.b_scope = 'taxon'
GROUP BY ALL ORDER BY datasets DESC, links DESC LIMIT 20;
```

Look at the other direction as well (`t.mid = l.b`): who eats, visits or infects the taxon.

## What to cite

Run this with the same filter as the answer. Then add HYRAX itself (`cite_hyrax` in datasets.json, or `scripts/hyrax.py cite`).

```sql
SELECT s.stage_id, s.citation, s.basis, count(*) AS links
FROM links l
JOIN taxa t ON t.mid = l.a
JOIN sources s USING (stage_id)
WHERE t.accepted_name = 'Apis mellifera'
GROUP BY ALL ORDER BY links DESC;
```

## Counting

```sql
-- unique interactions of one type, without predictions and without the pooled dataset
SELECT count(*) FROM interactions
WHERE interaction = 'pollination' AND n_sources_not_inferred > 0
  AND strongest_evidence <> 'inferred_model'
  AND sets <> 'mut_poll_global_compilations_wol_families';
```
