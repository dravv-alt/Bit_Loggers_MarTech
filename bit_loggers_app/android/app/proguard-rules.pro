# Flutter & Platform Channel keep rules for R8 / ProGuard release minification
-keep class io.flutter.app.** { *; }
-keep class io.flutter.plugin.** { *; }
-keep class io.flutter.util.** { *; }
-keep class io.flutter.view.** { *; }
-keep class io.flutter.** { *; }
-keep class io.flutter.plugins.** { *; }
-keep class com.bitloggers.martech.bit_loggers_app.MainActivity { *; }
-dontwarn java.lang.invoke.StringConcatFactory
