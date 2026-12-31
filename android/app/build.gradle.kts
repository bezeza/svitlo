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
        versionCode = 27
        versionName = "2.9"
    }
    buildFeatures {
        buildConfig = true
    }
    // Один код, дві версії: github оновлюється сама з Releases, play — лише через Google Play
    flavorDimensions += "store"
    productFlavors {
        create("github") {
            dimension = "store"
            buildConfigField("boolean", "SELF_UPDATE", "true")
            buildConfigField("String", "SITE", "\"https://bezeza.github.io/svitlo/\"")
        }
        create("play") {
            dimension = "store"
            buildConfigField("boolean", "SELF_UPDATE", "false")
            // app=play ховає на сайті донат і APK: правила Google Play їх не дозволяють
            buildConfigField("String", "SITE", "\"https://bezeza.github.io/svitlo/?app=play\"")
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    // Ключ лежить поза репозиторієм; шлях і пароль передає release.sh
    val keystore = System.getenv("SVITLO_KEYSTORE")
    val password = System.getenv("SVITLO_PASSWORD")
    if (keystore != null && password != null) {
        signingConfigs.create("release") {
            storeFile = file(keystore)
            storePassword = password
            keyAlias = "svitlo"
            keyPassword = password
        }
        buildTypes.getByName("release").signingConfig = signingConfigs.getByName("release")
    }
}

dependencies {
    testImplementation("junit:junit:4.13.2")
    // у тестах на комп’ютері нема андроїдного org.json
    testImplementation("org.json:json:20250107")
}
