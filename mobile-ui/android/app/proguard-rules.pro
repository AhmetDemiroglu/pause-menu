# Add project specific ProGuard rules here.
# By default, the flags in this file are appended to flags specified
# in /usr/local/Cellar/android-sdk/24.3.3/tools/proguard/proguard-android.txt
# You can edit the include path and order by changing the proguardFiles
# directive in build.gradle.
#
# For more details, see
#   http://developer.android.com/guide/developing/tools/proguard.html

# react-native-reanimated
-keep class com.swmansion.reanimated.** { *; }
-keep class com.facebook.react.turbomodule.** { *; }

# Add any project specific keep options here:

# Expo modülleri optimize edilmez (küçültme ve karartma açık kalır). Expo seçenek nesnelerini (Record) Kotlin
# yansımasıyla okur; R8 optimizasyonu Expo kodunu değiştirince RecordTypeConverter'da property.javaField null
# döner ve uygulama açılışta çöker (PureScan Foods'ta "ExpoSplashScreen.setOptions has been rejected",
# NullPointerException, 2026-12-04). Silmeyin.
-keep,allowshrinking,allowobfuscation class expo.modules.** { *; }
