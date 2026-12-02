// Blocks a real `npm publish` unless JP explicitly opts in. Dry runs pass.
const dry = process.env.npm_config_dry_run === 'true';
if (!dry && process.env.MSA_SCOUT_PUBLISH_OK !== '1') {
  console.error('publish-guard: real publish blocked. Set MSA_SCOUT_PUBLISH_OK=1 only when you intend to publish this package.');
  process.exit(1);
}
