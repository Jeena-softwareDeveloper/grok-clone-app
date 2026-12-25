import { SIGNUP_SURFACE_HEADER } from "@rakazo/contracts";

const MOBILE_SURFACES = new Set(["ios", "android"]);

/**
 * Which requests may create an account. When plans are sold, the mobile apps sell nothing and
 * only sign in: accounts are created on the website, where the plan is chosen and paid for.
 */
export function signupAdmitter(options: {
  billed: boolean;
  base?: (headers: Headers | undefined) => boolean;
}): ((headers: Headers | undefined) => boolean) | undefined {
  if (!options.billed) return options.base;
  return (headers) => {
    if (MOBILE_SURFACES.has(headers?.get(SIGNUP_SURFACE_HEADER) ?? "")) return false;
    return options.base ? options.base(headers) : true;
  };
}
