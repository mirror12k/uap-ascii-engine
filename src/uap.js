// Single seam to the UAP game engine dependency.
//
// `uap-game-engine` is installed from a pinned GitHub commit tarball (see package.json). Upstream only
// publishes a prebuilt `dist/` to npm, so for the git/tarball install we import the sources directly –
// they are plain ES modules and get bundled by esbuild.  If you switch to the npm release, change this
// one line to `export * from 'uap-game-engine';`.
export * from 'uap-game-engine/src/index.js';
