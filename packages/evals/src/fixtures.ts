/**
 * What the web app's fixture mode needs (SPECTOR_FIXTURE_MODE, development only): recorded sources, the
 * fixture model and the fixed "as of" date. Kept to this minimum so the app never pulls in the eval runner.
 */
export { FixtureFetch, loadFixtureStore, FIXTURES_DIR, type FixtureStore } from "./fixture-fetch";
export { FixtureModel } from "./fixture-model";
export { FIXTURE_TODAY } from "./runner";
