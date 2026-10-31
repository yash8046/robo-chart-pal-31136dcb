export interface DeliveryReceipt { status: string; attempt_count: number }

export function shouldSendTrackedDevice(receipt: DeliveryReceipt | undefined, maxAttempts = 3): boolean {
  return !receipt || (receipt.status === 'failed' && receipt.attempt_count < maxAttempts);
}

export function isCompletedPersonalClaim(reason: string | undefined): boolean {
  return reason === 'dedup';
}