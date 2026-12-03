import { packagePolicy } from "./.puli/policies/package.mjs";
import { projectOverridePolicies } from "./.puli/policies/project-overrides.mjs";
import { packageProfile } from "./.puli/profiles.mjs";

export default [
  ...packageProfile(),
  packagePolicy(),
  ...projectOverridePolicies(),
];
