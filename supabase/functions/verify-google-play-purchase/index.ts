import { handleVerifyPaymentRequest } from "../_shared/google-play-payments.ts";

Deno.serve(handleVerifyPaymentRequest);
