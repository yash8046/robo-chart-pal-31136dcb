package com.algo.insight;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "StartupTrace")
public class StartupTracePlugin extends Plugin {
    @PluginMethod
    public void mark(PluginCall call) {
        String event = call.getString("event", "js.unknown");
        StartupTrace.mark(event);
        call.resolve(new JSObject().put("ok", true));
    }
}