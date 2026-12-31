import org.jetbrains.kotlin.gradle.dsl.JvmTarget

plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.android)
}

// The build's number: CI's (the workflow's run number plus the repository's offset, A-50), else 1 for a local build.
val runNumber: Int = (System.getenv("ANDROID_BUILD_NUMBER") ?: System.getenv("GITHUB_RUN_NUMBER") ?: "1").toInt()

android {
    namespace = "io.github.juanbonastre.bonicalendar"
    compileSdk = 35

    defaultConfig {
        applicationId = "io.github.juanbonastre.bonicalendar"
        minSdk = 29
        targetSdk = 35
        versionCode = runNumber
        versionName = "0.1.$runNumber"
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            // Every build signs with the debug key: the release's is only in the workflow's job `sign`, never beside
            // Gradle and what it downloads (T-24).
            signingConfig = signingConfigs.getByName("debug")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

kotlin {
    compilerOptions {
        jvmTarget.set(JvmTarget.JVM_17)
    }
}

dependencies {
    implementation(libs.androidx.core.ktx)
    implementation(libs.androidx.webkit)
    implementation(libs.androidx.activity)
    implementation(libs.unifiedpush.connector)
    testImplementation(libs.junit)
}
