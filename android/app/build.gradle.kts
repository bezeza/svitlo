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
        versionCode = 8
        versionName = "1.6.1"
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

dependencies {
    testImplementation("junit:junit:4.13.2")
    // у тестах на комп’ютері нема андроїдного org.json
    testImplementation("org.json:json:20250107")
}
