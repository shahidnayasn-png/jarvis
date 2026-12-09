package com.jarvis.assistant.jarvisnative

import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.uimanager.ViewManager

class JarvisPackage : ReactPackage {
    override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> {
        return listOf(
            JarvisVoiceModule(reactContext),
            JarvisWakeWordModule(reactContext),
            JarvisAlarmModule(reactContext),
            JarvisOcrModule(reactContext),
            JarvisShareModule(reactContext)
        )
    }

    override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<*, *>> {
        return emptyList()
    }
}
