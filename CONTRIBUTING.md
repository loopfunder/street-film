# Contributing a Shot to Street Film

Pick any open shot ticket (`desk/items/s001.json` through `s024.json`) and submit one UTF-8 JSON file at `shots/<id>/shot.json`.

## Tone and framing

Keep camera movement quiet, unhurried, and grounded in real architecture. Avoid abrupt speed changes, Dutch roll angles (`|roll| <= 8 deg`), or trailer-style whip-pans.

## Check locally

```sh
node tools/desk-check/local.mjs shots/s003/shot.json
```

The checker evaluates the smooth Catmull-Rom camera trajectory on every integer frame and prints exact travel distance, peak speed, peak acceleration, and any volume, clearance, or framing issues.

## Credit

Once accepted and rendered into a film cut, your handle appears in the end credits roll beside your shot number and title, and on the interactive storyboard page.
