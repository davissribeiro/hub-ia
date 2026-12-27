# ProGuard rules for Hub IA WebView bridge
-keepclassmembers class io.github.davissribeiro.hubia.MainActivity$AndroidBridge {
    @android.webkit.JavascriptInterface <methods>;
}
