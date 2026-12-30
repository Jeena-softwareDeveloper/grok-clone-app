import { INVITED_TRIAL_WEEKS } from "@rakazo/contracts";

export const INVITED_TRIAL_DAYS = INVITED_TRIAL_WEEKS * 7;

/** The billing provider returns here after checkout; served by the API through the web origin. */
export const BILLING_RETURN_PATH = "/api/v1/billing/return";
