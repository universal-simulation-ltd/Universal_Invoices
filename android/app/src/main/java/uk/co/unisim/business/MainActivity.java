package uk.co.unisim.business;

import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        // A plugin that lives in this project, not in an npm package, has to be
        // registered by hand, and BEFORE super.onCreate builds the bridge.
        registerPlugin(DocumentScannerPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
