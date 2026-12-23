package com.lumamap.app;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(ExternalDisplayPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
