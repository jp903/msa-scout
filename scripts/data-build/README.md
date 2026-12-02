# Data build scripts (run by maintainers, not at install time)
Snapshots in data/snapshots/ were built on 2026-11-30 (CT) by Grok Bot from public, keyless sources:
- acs_property_tax_state_county.json, acs_property_tax_zcta.json — Census ACS 2020-2024 5-yr summary file tables B25103 / B25077 (www2.census.gov table-based SF).
- zip_to_county.json — Census 2020 ZCTA-county relationship file.
- fema_nri_county.json — FEMA National Risk Index county feature service (ArcGIS, keyless).
- hud_fy2027_national.json — HUD FY27_safmrs.xlsx + FY27_FMRs.xlsx.
- data/restricted/naic_dwelling_2023.json — NAIC 2023 Homeowners Report Table 4, parsed from the public PDF. RESTRICTED (NAIC reprint notice): gitignored and excluded from the npm package; the engine loads it only if present (or from $MSA_SCOUT_RESTRICTED_DIR).
