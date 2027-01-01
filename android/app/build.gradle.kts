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
        versionCode = 28
        versionName = "2.10"
        buildConfigField("boolean", "PLAY", "false")
    }
    buildFeatures {
        buildConfig = true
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

    // Збірка для Google Play: без самооновлення (Play його забороняє) і без USE_EXACT_ALARM
    buildTypes.create("play") {
        initWith(buildTypes.getByName("release"))
        buildConfigField("boolean", "PLAY", "true")
    }
    sourceSets {
        for (type in listOf("debug", "release")) getByName(type).java.srcDir("src/github/java")
    }
}

dependencies {
    testImplementation("junit:junit:4.13.2")
    // у тестах на комп’ютері нема андроїдного org.json
    testImplementation("org.json:json:20250107")
}
