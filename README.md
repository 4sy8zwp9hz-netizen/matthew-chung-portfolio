# Matthew Chung — Engineering Portfolio

**[Visit the website](https://4sy8zwp9hz-netizen.github.io/matthew-chung-portfolio/)**

I investigate semiconductor quality problems and build tools that help engineers and shift leads act on the findings. The [portfolio](https://4sy8zwp9hz-netizen.github.io/matthew-chung-portfolio/) pairs investigation results with decisions, then shows how process controls and daily operations work on the floor.

## Try a decision

The [manufacturing workspace](https://4sy8zwp9hz-netizen.github.io/matthew-chung-portfolio/lab/) opens on yield review. The [full directory](https://4sy8zwp9hz-netizen.github.io/matthew-chung-portfolio/#demos) links to all 13 demos. Start with one example per area:

- **[Trace a yield loss](https://4sy8zwp9hz-netizen.github.io/matthew-chung-portfolio/lab/#yield).** Select April 9, narrow the list to surface failures and open a wafer. Compare incoming and later inspections at the same chip position. Was the defect there before processing?
- **[Review a setting change](https://4sy8zwp9hz-netizen.github.io/matthew-chung-portfolio/lab/#grating).** Check the fit, exclude a wafer with repeated visits and change the target. See when a tool has enough evidence to propose a setting and when the proposal is withheld.
- **[Follow a cleanroom request](https://4sy8zwp9hz-netizen.github.io/matthew-chung-portfolio/lab/#requests).** Submit a sample ticket, find it in the queue, then record fulfillment or explain why it could not be filled. Check the history for the result.

All workspace records, limits and operating rules are fictional. Entries stay in memory in this tab; reload or use **Reset demo** to start over. Attachments use sample illustrations. No files are uploaded, messages delivered or production systems contacted. CSV exports are generated in the browser.

## Reading the investigations

The [resistance study](https://4sy8zwp9hz-netizen.github.io/webpage_presentation_example/studies/resistance/) provides the fixed 345-wafer rank correlations; the comparison tests whether an apparent relationship holds within a more comparable population. In the [burn-in study](https://4sy8zwp9hz-netizen.github.io/webpage_presentation_example/studies/qualification/), select Protocol 01 across all weeks. Count wafers with a median paired threshold-current ratio above 1 within each recorded outcome: 1,041 of 1,117 across both non-pass groups and 217 of 962 qualified. These are wafer comparisons, not chip yield.

- [Full engineering portfolio](https://github.com/4sy8zwp9hz-netizen/manufacturing-software-portfolio)
- [Manufacturing Yield Platform](https://github.com/4sy8zwp9hz-netizen/manufacturing-analytics-platform)
- [Interactive investigations](https://4sy8zwp9hz-netizen.github.io/webpage_presentation_example/)

This is a separate website repository. It does not replace or modify the linked repositories, investigations, or demos.

## Development

The landing page is script-free. The workspace uses browser-native JavaScript modules. Use Python 3.11+ and Node.js 22+; no package installation or build step is needed.

```sh
python tools/validate_site.py
node --test tests/*.test.mjs
python -m http.server 8765 --bind 127.0.0.1 --directory dist
```

Open `http://127.0.0.1:8765/` or `http://127.0.0.1:8765/lab/#yield`. Serve over HTTP so the browser can load ES modules.

## Deployment

GitHub Pages uses the **GitHub Actions** publishing source. Pushes to `main` run validation, upload only `dist/`, and publish it to the project URL. Pull requests run validation without deploying. The workflow pins its GitHub-maintained actions to reviewed commit versions, and only the deployment job has Pages write permission.

Relative stylesheet, image, and section links work under the `/matthew-chung-portfolio/` project path. Absolute canonical and social-preview URLs identify this website. No custom domain or account-level Pages settings are required.

## Public boundaries

Software screenshots and demos use fictional data and independent implementations. Separately linked investigations use anonymized observed data, as described on those reports. Scale and activity figures are dated aggregate snapshots—not demo data or unique-user counts.

No proprietary source, credentials, internal endpoints, production records, or private screenshots are included. The small-group demo is separate from the live personal application and its backend.

## Structure

```text
dist/                   Published portfolio and local assets
dist/lab/               Interactive workspace, models and simulated workflows
tests/                  Calculation, decision and workflow tests
tools/validate_site.py  Page, link and public-boundary checks
.github/workflows/     Validation and Pages deployment
```

## Contact

[Email](mailto:matthewvchung@gmail.com) · [LinkedIn](https://www.linkedin.com/in/matthew-chung-292a0446/)

Released under the [MIT License](LICENSE).
