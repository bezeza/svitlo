plugins {
    id("com.android.application")
}

android {
    namespace = "io.github.bezeza.svitlo"
    compileSdk = 37

    defaultConfig {
        applicationId = "io.github.bezeza.svitlo"
        minSdk = 26
        targetSdk = 36
        versionCode = 2
        versionName = "1.1"
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}
