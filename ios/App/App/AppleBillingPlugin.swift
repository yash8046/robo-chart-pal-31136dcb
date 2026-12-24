import Foundation
import Capacitor
import StoreKit

/**
 * AppleBilling — StoreKit 2 bridge for Algo Insight.
 *
 * Drop this file into `ios/App/App/` after running `npx cap add ios`.
 * It mirrors the Google Play BillingPlugin contract used by
 * `src/lib/appleBillingService.ts`:
 *
 *   getProducts / purchase / finishTransaction /
 *   getUnfinishedTransactions / getCurrentEntitlements / manageSubscriptions
 *
 * Safety model (same as Play):
 *  - `appAccountToken` (our Supabase user id) is ALWAYS attached to a purchase
 *    so the backend can bind the transaction to the right account.
 *  - Transactions are NEVER finished here. JS finishes them only after the
 *    backend confirms crediting, so Apple re-delivers anything we lost.
 */
@objc(AppleBillingPlugin)
public class AppleBillingPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "AppleBillingPlugin"
    public let jsName = "AppleBilling"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "isAvailable", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getProducts", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "purchase", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "finishTransaction", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getUnfinishedTransactions", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getCurrentEntitlements", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "manageSubscriptions", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "showManageSubscriptions", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "requestReview", returnType: CAPPluginReturnPromise)
    ]

    /// JS calls this before anything else to decide whether StoreKit is usable.
    @objc func isAvailable(_ call: CAPPluginCall) {
        call.resolve(["available": AppStore.canMakePayments])
    }

    private var updatesTask: Task<Void, Never>?

    public override func load() {
        // Listen for transactions that arrive outside a purchase call
        // (Ask to Buy approvals, renewals, offline retries, re-installs).
        updatesTask = Task.detached { [weak self] in
            for await update in Transaction.updates {
                guard let self = self, case .verified(let transaction) = update else { continue }
                self.notifyListeners("appleTransactionUpdated",
                                     data: ["transaction": self.serialize(transaction)])
            }
        }
    }

    deinit { updatesTask?.cancel() }

    // MARK: - Products

    @objc func getProducts(_ call: CAPPluginCall) {
        let ids = call.getArray("productIds", String.self) ?? []
        guard !ids.isEmpty else { call.resolve(["products": "[]"]); return }
        Task {
            do {
                let products = try await Product.products(for: ids)
                // Keys MUST match `AppleProductInfo` in src/lib/appleBillingService.ts.
                let payload: [[String: Any]] = products.map { p in
                    var dict: [String: Any] = [
                        "productId": p.id,
                        "type": p.subscription != nil ? "subs" : "inapp",
                        "title": p.displayName,
                        "description": p.description,
                        "displayPrice": p.displayPrice,
                        "price": NSDecimalNumber(decimal: p.price).doubleValue,
                        "currencyCode": p.priceFormatStyle.currencyCode ?? ""
                    ]
                    if let sub = p.subscription {
                        dict["subscriptionPeriod"] = Self.isoPeriod(sub.subscriptionPeriod)
                        if let intro = sub.introductoryOffer {
                            dict["introductoryOffer"] = [
                                "displayPrice": intro.displayPrice,
                                "period": Self.isoPeriod(intro.period),
                                "paymentMode": String(describing: intro.paymentMode)
                            ]
                        }
                    }
                    return dict
                }
                call.resolve(["products": self.jsonString(payload)])
            } catch {
                call.reject("products_failed: \(error.localizedDescription)")
            }
        }
    }

    private static func isoPeriod(_ period: Product.SubscriptionPeriod) -> String {
        let unit: String
        switch period.unit {
        case .day: unit = "D"
        case .week: unit = "W"
        case .month: unit = "M"
        case .year: unit = "Y"
        @unknown default: unit = "M"
        }
        return "P\(period.value)\(unit)"
    }

    // MARK: - Purchase

    @objc func purchase(_ call: CAPPluginCall) {
        guard let productId = call.getString("productId") else {
            call.reject("productId is required"); return
        }
        guard let tokenString = call.getString("appAccountToken"),
              let appAccountToken = UUID(uuidString: tokenString) else {
            // Never purchase without an account binding — an unbound purchase
            // becomes an orphan the backend cannot credit.
            call.reject("appAccountToken (user id) is required"); return
        }
        let quantity = max(1, min(10, call.getInt("quantity") ?? 1))

        Task {
            do {
                guard let product = try await Product.products(for: [productId]).first else {
                    // StoreKit returns an EMPTY array (not an error) when the id
                    // does not exist for this bundle id / storefront, or when the
                    // product is not yet "Ready to Submit" / the Paid Apps
                    // agreement is not active. Surface the id so it is actionable.
                    CAPLog.print("[AppleBilling] unknown product id \(productId) — check App Store Connect")
                    call.reject("unknown_product: \(productId)"); return
                }
                var options: Set<Product.PurchaseOption> = [.appAccountToken(appAccountToken)]
                if quantity > 1 { options.insert(.quantity(quantity)) }

                let result = try await product.purchase(options: options)
                switch result {
                case .success(let verification):
                    switch verification {
                    case .verified(let transaction):
                        call.resolve(self.serialize(transaction))
                    case .unverified(_, let error):
                        call.reject("unverified: \(error.localizedDescription)")
                    }
                case .pending:
                    // Ask to Buy / SCA — Transaction.updates delivers it later.
                    call.resolve([
                        "transactionId": "",
                        "productId": productId,
                        "pending": true
                    ])
                case .userCancelled:
                    call.reject("cancelled")
                @unknown default:
                    call.reject("unknown_purchase_result")
                }
            } catch {
                call.reject("purchase_failed: \(error.localizedDescription)")
            }
        }
    }

    // MARK: - Finish / recovery

    @objc func finishTransaction(_ call: CAPPluginCall) {
        guard let id = call.getString("transactionId"), let txId = UInt64(id) else {
            call.reject("transactionId is required"); return
        }
        Task {
            for await item in Transaction.unfinished {
                guard case .verified(let transaction) = item else { continue }
                if transaction.id == txId {
                    await transaction.finish()
                    call.resolve(["finished": true])
                    return
                }
            }
            // Already finished by StoreKit — treat as success so JS clears it.
            call.resolve(["finished": true])
        }
    }

    @objc func getUnfinishedTransactions(_ call: CAPPluginCall) {
        Task {
            var out: [[String: Any]] = []
            for await item in Transaction.unfinished {
                if case .verified(let transaction) = item { out.append(self.serialize(transaction)) }
            }
            call.resolve(["transactions": self.jsonString(out)])
        }
    }

    @objc func getCurrentEntitlements(_ call: CAPPluginCall) {
        Task {
            var out: [[String: Any]] = []
            for await item in Transaction.currentEntitlements {
                if case .verified(let transaction) = item { out.append(self.serialize(transaction)) }
            }
            call.resolve(["transactions": self.jsonString(out)])
        }
    }

    @objc func manageSubscriptions(_ call: CAPPluginCall) {
        Task { @MainActor in
            guard let scene = self.bridge?.viewController?.view?.window?.windowScene else {
                call.reject("no_window_scene"); return
            }
            do {
                try await AppStore.showManageSubscriptions(in: scene)
                call.resolve()
            } catch {
                call.reject("manage_failed: \(error.localizedDescription)")
            }
        }
    }

    /// Alias kept in sync with the JS bridge name.
    @objc func showManageSubscriptions(_ call: CAPPluginCall) {
        manageSubscriptions(call)
    }

    /// Apple's own rating prompt. Guideline 5.6.1 disallows custom ones. iOS
    /// decides whether it actually appears (at most 3 times a year).
    @objc func requestReview(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard let scene = self.bridge?.viewController?.view?.window?.windowScene else {
                call.reject("no_window_scene"); return
            }
            SKStoreReviewController.requestReview(in: scene)
            call.resolve()
        }
    }

    // MARK: - Helpers

    /// Keys MUST match `AppleTransactionResult` in src/lib/appleBillingService.ts
    /// (epoch milliseconds, `expirationDate` — not ISO strings / `expiryDate`).
    private func serialize(_ t: Transaction) -> [String: Any] {
        var dict: [String: Any] = [
            "transactionId": String(t.id),
            "originalTransactionId": String(t.originalID),
            "productId": t.productID,
            "quantity": t.purchasedQuantity,
            "purchaseDate": Int64(t.purchaseDate.timeIntervalSince1970 * 1000),
            "pending": false
        ]
        if let expires = t.expirationDate {
            dict["expirationDate"] = Int64(expires.timeIntervalSince1970 * 1000)
        }
        if let token = t.appAccountToken {
            dict["appAccountToken"] = token.uuidString
        }
        return dict
    }

    private func jsonString(_ value: Any) -> String {
        guard let data = try? JSONSerialization.data(withJSONObject: value),
              let s = String(data: data, encoding: .utf8) else { return "[]" }
        return s
    }
}
