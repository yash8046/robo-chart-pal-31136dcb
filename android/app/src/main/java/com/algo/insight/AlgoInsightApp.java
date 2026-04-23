package com.algo.insight;

import android.app.Application;
import android.util.Log;

import com.google.android.gms.ads.MobileAds;

/**
 * Custom Application class that initializes MobileAds SDK
 * and the App Open Ad manager on app creation.
 */
public class AlgoInsightApp extends Application {

    private static final String TAG = "AlgoInsightApp";
    private AppOpenAdManager appOpenAdManager;

    @Override
    public void onCreate() {
        super.onCreate();

        // Initialize Mobile Ads SDK
        MobileAds.initialize(this, initializationStatus -> {
            Log.d(TAG, "MobileAds SDK initialized");
        });

        // Start App Open Ad manager
        appOpenAdManager = new AppOpenAdManager(this);
        appOpenAdManager.loadAd();
    }

    public AppOpenAdManager getAppOpenAdManager() {
        return appOpenAdManager;
    }
}
