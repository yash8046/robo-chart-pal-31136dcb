package com.algo.insight;

import android.util.Log;
import androidx.annotation.NonNull;
import androidx.annotation.Nullable;

import com.android.billingclient.api.*;
import com.getcapacitor.*;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

@CapacitorPlugin(name = "PlayBilling")
public class BillingPlugin extends Plugin implements PurchasesUpdatedListener {

    private static final String TAG = "PlayBilling";
    private BillingClient billingClient;
    private PluginCall pendingPurchaseCall;
    private String pendingProductType;
    private int pendingQuantity = 1;

    private void logBillingResult(String action, BillingResult result) {
        Log.d(TAG, action + " response=" + result.getResponseCode() + " message=" + result.getDebugMessage());
    }

    private JSObject purchaseToJson(Purchase purchase) throws Exception {
        JSObject ret = new JSObject();
        int quantity = Math.max(1, pendingQuantity);
        AccountIdentifiers identifiers = purchase.getAccountIdentifiers();
        if (identifiers != null) {
            // Quantity now travels in obfuscatedProfileId; obfuscatedAccountId
            // carries the app user id so orphaned purchases stay mappable.
            // Legacy purchases still encode quantity in obfuscatedAccountId.
            String qtyTag = identifiers.getObfuscatedProfileId();
            if (qtyTag == null || !qtyTag.startsWith("qty_")) {
                qtyTag = identifiers.getObfuscatedAccountId();
            }
            if (qtyTag != null && qtyTag.startsWith("qty_")) {
                try {
                    quantity = Math.max(1, Math.min(100, Integer.parseInt(qtyTag.replace("qty_", ""))));
                } catch (NumberFormatException ignored) {}
            }
            String buyerAccountId = identifiers.getObfuscatedAccountId();
            if (buyerAccountId != null && !buyerAccountId.startsWith("qty_")) {
                ret.put("accountId", buyerAccountId);
            }
        }
        ret.put("productId", purchase.getProducts().isEmpty() ? "" : purchase.getProducts().get(0));
        ret.put("purchaseToken", purchase.getPurchaseToken());
        ret.put("orderId", purchase.getOrderId());
        ret.put("state", purchase.getPurchaseState());
        ret.put("isAcknowledged", purchase.isAcknowledged());
        ret.put("purchaseTime", purchase.getPurchaseTime());
        ret.put("quantity", quantity);
        return ret;
    }

    @Override
    public void load() {
        billingClient = BillingClient.newBuilder(getContext())
                .setListener(this)
                .enablePendingPurchases(PendingPurchasesParams.newBuilder().enableOneTimeProducts().build())
                .build();

        billingClient.startConnection(new BillingClientStateListener() {
            @Override
            public void onBillingSetupFinished(@NonNull BillingResult result) {
                logBillingResult("Billing setup finished", result);
            }

            @Override
            public void onBillingServiceDisconnected() {
                Log.w(TAG, "Billing service disconnected — will reconnect on next call");
                // Lazy reconnect on next ensureConnected() call rather than tight retry loops here
            }
        });
    }

    private void ensureConnected(Runnable onReady, PluginCall call) {
        if (billingClient == null) {
            billingClient = BillingClient.newBuilder(getContext())
                    .setListener(this)
                    .enablePendingPurchases(PendingPurchasesParams.newBuilder().enableOneTimeProducts().build())
                    .build();
        }
        if (billingClient.isReady()) {
            onReady.run();
            return;
        }
        billingClient.startConnection(new BillingClientStateListener() {
            @Override
            public void onBillingSetupFinished(@NonNull BillingResult result) {
                logBillingResult("Billing reconnect", result);
                if (result.getResponseCode() == BillingClient.BillingResponseCode.OK) {
                    onReady.run();
                } else {
                    call.reject("Billing connect failed: " + result.getResponseCode());
                }
            }

            @Override
            public void onBillingServiceDisconnected() {
                Log.w(TAG, "Billing service disconnected during reconnect");
                call.reject("Billing service disconnected");
            }
        });
    }

    /**
     * Query active subscriptions.
     */
    @PluginMethod
    public void getActiveSubscriptions(PluginCall call) {
        ensureConnected(() -> {
            billingClient.queryPurchasesAsync(
                    QueryPurchasesParams.newBuilder()
                            .setProductType(BillingClient.ProductType.SUBS)
                            .build(),
                    (result, purchases) -> {
                        logBillingResult("Query subscriptions", result);
                        try {
                            JSONArray arr = new JSONArray();
                            for (Purchase p : purchases) {
                                if (p.getPurchaseState() == Purchase.PurchaseState.PURCHASED) {
                                    JSONObject obj = new JSONObject();
                                    obj.put("productId", p.getProducts().get(0));
                                    obj.put("purchaseToken", p.getPurchaseToken());
                                    obj.put("orderId", p.getOrderId());
                                    obj.put("isAcknowledged", p.isAcknowledged());
                                    obj.put("purchaseTime", p.getPurchaseTime());
                                    arr.put(obj);

                                    // Auto-acknowledge if needed
                                    if (!p.isAcknowledged()) {
                                        AcknowledgePurchaseParams ackParams =
                                                AcknowledgePurchaseParams.newBuilder()
                                                        .setPurchaseToken(p.getPurchaseToken())
                                                        .build();
                                        billingClient.acknowledgePurchase(ackParams, ackResult -> {
                                            logBillingResult("Acknowledge subscription", ackResult);
                                        });
                                    }
                                }
                            }
                            JSObject ret = new JSObject();
                            ret.put("subscriptions", arr.toString());
                            call.resolve(ret);
                        } catch (Exception e) {
                            call.reject("Parse error", e);
                        }
                    });
        }, call);
    }

    /**
     * Query one-time (INAPP) purchases.
     */
    @PluginMethod
    public void getInAppPurchases(PluginCall call) {
        ensureConnected(() -> {
            billingClient.queryPurchasesAsync(
                    QueryPurchasesParams.newBuilder()
                            .setProductType(BillingClient.ProductType.INAPP)
                            .build(),
                    (result, purchases) -> {
                        logBillingResult("Query in-app purchases", result);
                        try {
                            JSONArray arr = new JSONArray();
                            for (Purchase p : purchases) {
                                if (p.getPurchaseState() == Purchase.PurchaseState.PURCHASED) {
                                    JSONObject obj = new JSONObject();
                                    obj.put("productId", p.getProducts().get(0));
                                    obj.put("purchaseToken", p.getPurchaseToken());
                                    obj.put("orderId", p.getOrderId());
                                    obj.put("isAcknowledged", p.isAcknowledged());
                                    obj.put("purchaseTime", p.getPurchaseTime());
                                    arr.put(obj);
                                }
                            }
                            JSObject ret = new JSObject();
                            ret.put("purchases", arr.toString());
                            call.resolve(ret);
                        } catch (Exception e) {
                            call.reject("Parse error", e);
                        }
                    });
        }, call);
    }

    /**
     * Launch a subscription purchase flow.
     * Expects: { productId: string, offerToken: string, accountId: string }
     *
     * `accountId` is the app user id and is attached to the Play purchase as
     * obfuscatedAccountId, so the backend can always map an orphaned purchase
     * back to an account even if client-side verification never runs.
     */
    @PluginMethod
    public void purchaseSubscription(PluginCall call) {
        String productId = call.getString("productId");
        final String accountId = call.getString("accountId");
        if (productId == null) {
            call.reject("productId is required");
            return;
        }


        ensureConnected(() -> {
            List<QueryProductDetailsParams.Product> products = new ArrayList<>();
            products.add(QueryProductDetailsParams.Product.newBuilder()
                    .setProductId(productId)
                    .setProductType(BillingClient.ProductType.SUBS)
                    .build());

            billingClient.queryProductDetailsAsync(
                    QueryProductDetailsParams.newBuilder().setProductList(products).build(),
                    (result, queryResult) -> {
                        logBillingResult("Query subscription product " + productId, result);
                        List<ProductDetails> detailsList = (queryResult == null || queryResult.getProductDetailsList() == null)
                                ? new ArrayList<>() : queryResult.getProductDetailsList();
                        if (result.getResponseCode() != BillingClient.BillingResponseCode.OK || detailsList.isEmpty()) {
                            call.reject("Subscription unavailable in this Play Store track: " + productId + " (code " + result.getResponseCode() + ", " + result.getDebugMessage() + ")");
                            return;
                        }

                        ProductDetails details = detailsList.get(0);
                        List<ProductDetails.SubscriptionOfferDetails> offers =
                                details.getSubscriptionOfferDetails();

                        if (offers == null || offers.isEmpty()) {
                            call.reject("No offers for product: " + productId);
                            return;
                        }

                        // Prefer the base-plan offer (offerId == null) unless caller passes an explicit offerToken.
                        // This avoids accidentally enrolling the user in an intro/trial offer when they expected the base price.
                        String requestedOffer = call.getString("offerToken");
                        ProductDetails.SubscriptionOfferDetails selectedOffer = null;
                        if (requestedOffer != null) {
                            for (ProductDetails.SubscriptionOfferDetails o : offers) {
                                if (o.getOfferToken().equals(requestedOffer)) {
                                    selectedOffer = o;
                                    break;
                                }
                            }
                        }
                        if (selectedOffer == null) {
                            for (ProductDetails.SubscriptionOfferDetails o : offers) {
                                if (o.getOfferId() == null || o.getOfferId().isEmpty()) {
                                    selectedOffer = o;
                                    break;
                                }
                            }
                        }
                        if (selectedOffer == null) selectedOffer = offers.get(0);

                        List<BillingFlowParams.ProductDetailsParams> params = new ArrayList<>();
                        params.add(BillingFlowParams.ProductDetailsParams.newBuilder()
                                .setProductDetails(details)
                                .setOfferToken(selectedOffer.getOfferToken())
                                .build());

                        pendingPurchaseCall = call;
                        pendingProductType = BillingClient.ProductType.SUBS;

                        BillingFlowParams.Builder flowBuilder = BillingFlowParams.newBuilder()
                                .setProductDetailsParamsList(params);
                        if (accountId != null && !accountId.isEmpty()) {
                            flowBuilder.setObfuscatedAccountId(accountId);
                        }
                        BillingFlowParams flowParams = flowBuilder.build();

                        BillingResult flowResult = billingClient.launchBillingFlow(getActivity(), flowParams);
                        logBillingResult("Launch subscription flow " + productId, flowResult);
                    });
        }, call);
    }

    /**
     * Launch a one-time (INAPP) purchase flow.
     * Expects: { productId: string, quantity?: number, accountId: string }
     */
    @PluginMethod
    public void purchaseInApp(PluginCall call) {
        String productId = call.getString("productId");
        final String accountId = call.getString("accountId");
        Integer requestedQuantity = call.getInt("quantity");
        int quantity = Math.max(1, Math.min(100, requestedQuantity == null ? 1 : requestedQuantity));
        if (productId == null) {
            call.reject("productId is required");
            return;
        }

        ensureConnected(() -> {
            billingClient.queryPurchasesAsync(
                    QueryPurchasesParams.newBuilder()
                            .setProductType(BillingClient.ProductType.INAPP)
                            .build(),
                    (ownedResult, ownedPurchases) -> {
                        logBillingResult("Preflight query in-app purchases", ownedResult);
                        for (Purchase owned : ownedPurchases) {
                            if (owned.getPurchaseState() == Purchase.PurchaseState.PURCHASED && owned.getProducts().contains(productId)) {
                                try {
                                    Log.d(TAG, "Returning owned consumable for recovery: " + productId);
                                    pendingQuantity = quantity;
                                    call.resolve(purchaseToJson(owned));
                                } catch (Exception e) {
                                    call.reject("Owned purchase parse error", e);
                                }
                                return;
                            }
                        }

            List<QueryProductDetailsParams.Product> products = new ArrayList<>();
            products.add(QueryProductDetailsParams.Product.newBuilder()
                    .setProductId(productId)
                    .setProductType(BillingClient.ProductType.INAPP)
                    .build());

            billingClient.queryProductDetailsAsync(
                    QueryProductDetailsParams.newBuilder().setProductList(products).build(),
                    (result, queryResult) -> {
                        logBillingResult("Query in-app product " + productId, result);
                        List<ProductDetails> detailsList = (queryResult == null || queryResult.getProductDetailsList() == null)
                                ? new ArrayList<>() : queryResult.getProductDetailsList();
                        if (result.getResponseCode() != BillingClient.BillingResponseCode.OK || detailsList.isEmpty()) {
                            call.reject("Credit pack unavailable in this Play Store track: " + productId + " (code " + result.getResponseCode() + ", " + result.getDebugMessage() + ")");
                            return;
                        }

                        ProductDetails details = detailsList.get(0);
                        List<BillingFlowParams.ProductDetailsParams> params = new ArrayList<>();
                        params.add(BillingFlowParams.ProductDetailsParams.newBuilder()
                                .setProductDetails(details)
                                .build());

                        pendingPurchaseCall = call;
                        pendingProductType = BillingClient.ProductType.INAPP;
                        pendingQuantity = quantity;

                        BillingFlowParams.Builder flowBuilder = BillingFlowParams.newBuilder()
                                .setProductDetailsParamsList(params)
                                .setObfuscatedProfileId("qty_" + quantity);
                        if (accountId != null && !accountId.isEmpty()) {
                            flowBuilder.setObfuscatedAccountId(accountId);
                        } else {
                            flowBuilder.setObfuscatedAccountId("qty_" + quantity);
                        }
                        BillingFlowParams flowParams = flowBuilder.build();

                        BillingResult flowResult = billingClient.launchBillingFlow(getActivity(), flowParams);
                        logBillingResult("Launch in-app flow " + productId, flowResult);
                    });
                    });
        }, call);
    }

    /**
     * Query localized formatted prices from Google Play for a list of products.
     * Expects: { products: [{ productId: string, type: 'subs' | 'inapp' }] }
     * Returns: { prices: JSON string of [{ productId, type, formattedPrice, priceCurrencyCode, priceAmountMicros }] }
     */
    @PluginMethod
    public void queryProductPrices(PluginCall call) {
        JSArray requested = call.getArray("products");
        if (requested == null || requested.length() == 0) {
            JSObject empty = new JSObject();
            empty.put("prices", "[]");
            call.resolve(empty);
            return;
        }

        final List<QueryProductDetailsParams.Product> subsList = new ArrayList<>();
        final List<QueryProductDetailsParams.Product> inappList = new ArrayList<>();
        try {
            for (int i = 0; i < requested.length(); i++) {
                JSONObject o = requested.getJSONObject(i);
                String pid = o.optString("productId", null);
                String type = o.optString("type", "inapp");
                if (pid == null || pid.isEmpty()) continue;
                String t = "subs".equalsIgnoreCase(type)
                        ? BillingClient.ProductType.SUBS
                        : BillingClient.ProductType.INAPP;
                QueryProductDetailsParams.Product p = QueryProductDetailsParams.Product.newBuilder()
                        .setProductId(pid)
                        .setProductType(t)
                        .build();
                if (BillingClient.ProductType.SUBS.equals(t)) subsList.add(p);
                else inappList.add(p);
            }
        } catch (Exception e) {
            call.reject("Invalid products payload", e);
            return;
        }

        final JSONArray out = new JSONArray();
        final int[] pending = new int[] { (subsList.isEmpty() ? 0 : 1) + (inappList.isEmpty() ? 0 : 1) };
        if (pending[0] == 0) {
            JSObject empty = new JSObject();
            empty.put("prices", "[]");
            call.resolve(empty);
            return;
        }

        final Runnable maybeResolve = () -> {
            if (pending[0] == 0) {
                JSObject ret = new JSObject();
                ret.put("prices", out.toString());
                call.resolve(ret);
            }
        };

        ensureConnected(() -> {
            if (!inappList.isEmpty()) {
                billingClient.queryProductDetailsAsync(
                        QueryProductDetailsParams.newBuilder().setProductList(inappList).build(),
                        (result, queryResult) -> {
                            logBillingResult("Query inapp prices", result);
                            try {
                                List<ProductDetails> list = (queryResult == null || queryResult.getProductDetailsList() == null)
                                        ? new ArrayList<ProductDetails>() : queryResult.getProductDetailsList();
                                {
                                    for (ProductDetails d : list) {
                                        ProductDetails.OneTimePurchaseOfferDetails one = d.getOneTimePurchaseOfferDetails();
                                        if (one == null) continue;
                                        JSONObject row = new JSONObject();
                                        row.put("productId", d.getProductId());
                                        row.put("type", "inapp");
                                        row.put("formattedPrice", one.getFormattedPrice());
                                        row.put("priceCurrencyCode", one.getPriceCurrencyCode());
                                        row.put("priceAmountMicros", one.getPriceAmountMicros());
                                        out.put(row);
                                    }
                                }
                            } catch (Exception e) {
                                Log.w(TAG, "inapp price parse error", e);
                            }
                            pending[0]--;
                            maybeResolve.run();
                        });
            }
            if (!subsList.isEmpty()) {
                billingClient.queryProductDetailsAsync(
                        QueryProductDetailsParams.newBuilder().setProductList(subsList).build(),
                        (result, queryResult) -> {
                            logBillingResult("Query subs prices", result);
                            try {
                                List<ProductDetails> list = (queryResult == null || queryResult.getProductDetailsList() == null)
                                        ? new ArrayList<ProductDetails>() : queryResult.getProductDetailsList();
                                {
                                    for (ProductDetails d : list) {
                                        List<ProductDetails.SubscriptionOfferDetails> offers = d.getSubscriptionOfferDetails();
                                        if (offers == null || offers.isEmpty()) continue;

                                        // Headline row reflects the recurring base
                                        // price (last phase of the first offer) for
                                        // back-compat with existing callers.
                                        ProductDetails.SubscriptionOfferDetails head = offers.get(0);
                                        List<ProductDetails.PricingPhase> headPhases = head.getPricingPhases().getPricingPhaseList();
                                        if (headPhases == null || headPhases.isEmpty()) continue;
                                        ProductDetails.PricingPhase base = headPhases.get(headPhases.size() - 1);

                                        JSONObject row = new JSONObject();
                                        row.put("productId", d.getProductId());
                                        row.put("type", "subs");
                                        row.put("formattedPrice", base.getFormattedPrice());
                                        row.put("priceCurrencyCode", base.getPriceCurrencyCode());
                                        row.put("priceAmountMicros", base.getPriceAmountMicros());

                                        // Full offer catalogue so the UI can show
                                        // trial / introductory pricing and pass the
                                        // correct offerToken at purchase time.
                                        JSONArray offersJson = new JSONArray();
                                        for (ProductDetails.SubscriptionOfferDetails o : offers) {
                                            JSONObject oj = new JSONObject();
                                            oj.put("offerToken", o.getOfferToken());
                                            oj.put("basePlanId", o.getBasePlanId());
                                            oj.put("offerId", o.getOfferId());
                                            JSONArray tagsJson = new JSONArray();
                                            List<String> tags = o.getOfferTags();
                                            if (tags != null) for (String t : tags) tagsJson.put(t);
                                            oj.put("offerTags", tagsJson);

                                            JSONArray phasesJson = new JSONArray();
                                            List<ProductDetails.PricingPhase> phs = o.getPricingPhases().getPricingPhaseList();
                                            if (phs != null) {
                                                for (ProductDetails.PricingPhase ph : phs) {
                                                    JSONObject pj = new JSONObject();
                                                    pj.put("formattedPrice", ph.getFormattedPrice());
                                                    pj.put("priceCurrencyCode", ph.getPriceCurrencyCode());
                                                    pj.put("priceAmountMicros", ph.getPriceAmountMicros());
                                                    pj.put("billingPeriod", ph.getBillingPeriod());
                                                    pj.put("billingCycleCount", ph.getBillingCycleCount());
                                                    pj.put("recurrenceMode", ph.getRecurrenceMode());
                                                    phasesJson.put(pj);
                                                }
                                            }
                                            oj.put("phases", phasesJson);
                                            offersJson.put(oj);
                                        }
                                        row.put("offers", offersJson);
                                        out.put(row);
                                    }
                                }
                            } catch (Exception e) {
                                Log.w(TAG, "subs price parse error", e);
                            }
                            pending[0]--;
                            maybeResolve.run();
                        });
            }
        }, call);
    }

    /**
     * Consume an INAPP purchase (for consumables like credit packs).
     * Expects: { purchaseToken: string }
     */
    @PluginMethod
    public void consumePurchase(PluginCall call) {
        String token = call.getString("purchaseToken");
        if (token == null) {
            call.reject("purchaseToken is required");
            return;
        }

        ConsumeParams params = ConsumeParams.newBuilder()
                .setPurchaseToken(token)
                .build();

        ensureConnected(() -> billingClient.consumeAsync(params, (result, outToken) -> {
            logBillingResult("Consume purchase", result);
            if (result.getResponseCode() == BillingClient.BillingResponseCode.OK) {
                JSObject ret = new JSObject();
                ret.put("consumed", true);
                call.resolve(ret);
            } else {
                call.reject("Consume failed: " + result.getResponseCode() + " " + result.getDebugMessage());
            }
        }), call);
    }

    // -------- PurchasesUpdatedListener --------

    @Override
    public void onPurchasesUpdated(@NonNull BillingResult result, @Nullable List<Purchase> purchases) {
        logBillingResult("Purchases updated", result);
        if (pendingPurchaseCall == null) return;

        if (result.getResponseCode() == BillingClient.BillingResponseCode.OK && purchases != null) {
            try {
                Purchase p = purchases.get(0);
                if (p.getPurchaseState() == Purchase.PurchaseState.PENDING) {
                    // Resolve (not reject) so the JS layer can queue this token for recovery
                    // once Google Play confirms the cash/voucher/UPI payment. The `state`
                    // field in the JSON tells the client this is still pending.
                    Log.d(TAG, "Purchase PENDING — handing off to JS for queued recovery: " + p.getPurchaseToken());
                    pendingPurchaseCall.resolve(purchaseToJson(p));
                    pendingPurchaseCall = null;
                    pendingProductType = null;
                    pendingQuantity = 1;
                    return;
                }

                if (p.getPurchaseState() != Purchase.PurchaseState.PURCHASED) {
                    pendingPurchaseCall.reject("Purchase not completed. State: " + p.getPurchaseState());
                    pendingPurchaseCall = null;
                    pendingProductType = null;
                    pendingQuantity = 1;
                    return;
                }

                // Subscriptions & non-consumables MUST be acknowledged within 3 days
                // or Google auto-refunds. Consumable credit packs are consumed
                // (which auto-acks) after backend verification, so no ack here.
                boolean isSubscription = BillingClient.ProductType.SUBS.equals(pendingProductType);
                if (isSubscription && !p.isAcknowledged()) {
                    final PluginCall callRef = pendingPurchaseCall;
                    final Purchase purchaseRef = p;
                    // Clear plugin-scoped state now so overlapping purchase flows
                    // can proceed while ack completes in the background.
                    pendingPurchaseCall = null;
                    pendingProductType = null;
                    pendingQuantity = 1;

                    AcknowledgePurchaseParams ackParams = AcknowledgePurchaseParams.newBuilder()
                            .setPurchaseToken(purchaseRef.getPurchaseToken())
                            .build();
                    billingClient.acknowledgePurchase(ackParams, ack -> {
                        logBillingResult("Purchase acknowledged", ack);
                        try {
                            JSObject ret = purchaseToJson(purchaseRef);
                            // Signal to JS whether the client-side ack succeeded.
                            // The backend also acks (belt-and-suspenders); on
                            // failure here the recovery loop will re-ack on
                            // next app open via getActiveSubscriptions().
                            boolean ackOk = ack.getResponseCode() == BillingClient.BillingResponseCode.OK;
                            ret.put("isAcknowledged", ackOk || purchaseRef.isAcknowledged());
                            ret.put("ackResponseCode", ack.getResponseCode());
                            callRef.resolve(ret);
                        } catch (Exception e) {
                            callRef.reject("Purchase parse error after ack", e);
                        }
                    });
                    return;
                }

                pendingPurchaseCall.resolve(purchaseToJson(p));
            } catch (Exception e) {
                pendingPurchaseCall.reject("Purchase parse error", e);
            }
        } else if (result.getResponseCode() == BillingClient.BillingResponseCode.USER_CANCELED) {
            pendingPurchaseCall.reject("User cancelled");
        } else {
            pendingPurchaseCall.reject("Purchase failed: " + result.getResponseCode() + " " + result.getDebugMessage());
        }

        pendingPurchaseCall = null;
        pendingProductType = null;
        pendingQuantity = 1;
    }
}
