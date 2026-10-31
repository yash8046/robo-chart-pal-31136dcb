import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';

// Exercise the actual database evidence function with synthetic provider responses.
function evidence(previous: object, current: object) {
  const sql = `select * from public.play_renewal_evidence('${JSON.stringify(previous)}'::jsonb, '${JSON.stringify(current)}'::jsonb, 'algo_499')`;
  const result = JSON.parse(execFileSync('lovable', ['supabase', 'query', sql, '--json'], { encoding: 'utf8' }));
  return result.rows;
}
const item = (order: string, expiry: string, units = '499') => ({
  productId: 'algo_499', latestSuccessfulOrderId: order, expiryTime: expiry,
  autoRenewingPlan: { recurringPrice: { currencyCode: 'INR', units } },
});
const original = { lineItems: [item('GPA.3327-1230-5440-37145', '2026-10-18T03:46:10.469Z')] };
const renewed = { subscriptionState: 'SUBSCRIPTION_STATE_ACTIVE', lineItems: [item('GPA.3327-1230-5440-37145..0', '2026-11-18T03:46:10.469Z')] };

describe('Google-confirmed renewal evidence', () => {
  it('both admin summary signatures include the ₹499 renewal and the ₹99 purchase in last 30 days', () => {
    const script = `import json,os,urllib.request
with open(os.path.expanduser('~/.cache/lovable-auth/session.json')) as f: session=json.load(f)['session']
values={}
with open('.env') as f:
 for line in f:
  if '=' in line:
   k,v=line.strip().split('=',1); values[k]=v.strip('"')
result=[]
for body in [{},{'_include_test':False}]:
 req=urllib.request.Request(values['VITE_SUPABASE_URL']+'/rest/v1/rpc/admin_revenue_summary',data=json.dumps(body).encode(),headers={'Content-Type':'application/json','apikey':values['VITE_SUPABASE_PUBLISHABLE_KEY'],'Authorization':'Bearer '+session['access_token']})
 with urllib.request.urlopen(req) as r: result.append(json.load(r)['revenue_30d'])
print(json.dumps(result))`;
    const result = JSON.parse(execFileSync('python3', ['-c', script], { encoding: 'utf8' }));
    expect(result).toEqual([598,598]);
  });
  it('records the ₹499 Elite renewal on 18 October, not the September original date', () => {
    const rows = evidence(original, renewed);
    expect(rows).toHaveLength(1);
    expect(Number(rows[0].amount)).toBe(499);
    expect(new Date(rows[0].purchase_time).toISOString()).toBe('2026-10-18T03:46:10.469Z');
  });
  it('does not count re-verification of the same order as another payment', () => {
    expect(evidence(renewed, renewed)).toEqual([]);
  });
  it('does not count grace-period extension as a paid renewal', () => {
    expect(evidence(original, { ...renewed, subscriptionState: 'SUBSCRIPTION_STATE_IN_GRACE_PERIOD' })).toEqual([]);
  });
  it('does not count zero-priced cycles as ₹499 revenue', () => {
    expect(evidence(original, { ...renewed, lineItems: [item('GPA.3327-1230-5440-37145..0', '2026-11-18T03:46:10.469Z', '0')] })).toEqual([]);
  });
});