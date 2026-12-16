# Contributing to Palka

Use Node.js 22 or 24. From a checkout run `npm ci`, `npm test`,
`npm run test:ui` (requires Google Chrome) and
`npm run check:package`. Serve the repository root with
`python3 -m http.server 8080 --bind 127.0.0.1` to try the gallery.

Change source in `src/core` and add a focused test under `test`. Keep the model
independent of rendering and document any browser dependencies. For a new public
subpath, update the build command, package exports, files and import maps. Test
the entry from a consumer project. The generated `dist` folder stays out of Git.

Describe the use case, any compatibility impact and the checks you ran in your
pull request. For UI changes include a small example and check keyboard input,
cancellation, touch, high pixel density and teardown. Keep examples runnable
without private assets, credentials or application services.
