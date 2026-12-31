import java.security.MessageDigest
import org.jetbrains.kotlin.gradle.dsl.JvmTarget

plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.android)
}

// The build's number: CI's (the workflow's run number plus the repository's offset, A-50), else 1 for a local build.
val runNumber: Int = (System.getenv("ANDROID_BUILD_NUMBER") ?: System.getenv("GITHUB_RUN_NUMBER") ?: "1").toInt()
// Built from this repo since 2026-10-23 (boni-android.yml): the first Boni's repo published up to versionCode 17
// (0.1.17), so the code starts above it and a phone that has that one takes this one as an update.
val versionBase = 100

android {
    namespace = "io.github.juanbonastre.boni"
    compileSdk = 35

    defaultConfig {
        applicationId = "io.github.juanbonastre.boni"
        minSdk = 29
        targetSdk = 35
        versionCode = versionBase + runNumber
        versionName = "0.2.$runNumber"
        // Boni has native code since the dictation (D-124): only for today's phones, or the APK would weigh four times it.
        ndk { abiFilters += "arm64-v8a" }
    }

    // sherpa-onnx's other ways in (C and C++), which the Kotlin one does not load.
    packaging {
        jniLibs { excludes += listOf("**/libsherpa-onnx-c-api.so", "**/libsherpa-onnx-cxx-api.so") }
    }

    buildTypes {
        // The test copy (task 109): beside the real app on a phone, never in its place (its own id; the release's
        // stays). Its name and what it leaves out are in src/debug.
        debug {
            applicationIdSuffix = ".prueba"
            versionNameSuffix = "-prueba"
        }
        release {
            isMinifyEnabled = false
            // Every build signs with the debug key: the release's is only in the workflow's job `sign`, never beside
            // Gradle and what it downloads (T-24).
            signingConfig = signingConfigs.getByName("debug")
        }
    }

    // The app's own texts, for the tests that draw a notice (Robolectric).
    testOptions { unitTests.isIncludeAndroidResources = true }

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

/** The Android that Robolectric runs. By itself it would download it while testing, past Gradle's hashes (T-24). */
val robolectricAndroid by configurations.creating { isTransitive = false }

dependencies {
    implementation(libs.androidx.core.ktx)
    implementation(libs.androidx.webkit)
    implementation(libs.androidx.activity)
    implementation(libs.androidx.work)
    implementation(libs.unifiedpush.connector)
    implementation(variantOf(libs.sherpa.onnx) { artifactType("aar") })
    implementation(libs.commons.compress)
    testImplementation(libs.junit)
    testImplementation(libs.json)
    testImplementation(libs.tink)
    testImplementation(libs.robolectric)
    robolectricAndroid(libs.android.all)
}

val robolectricFiles by tasks.registering(Sync::class) {
    from(robolectricAndroid)
    into(layout.buildDirectory.dir("robolectric"))
}
tasks.withType<Test>().configureEach {
    dependsOn(robolectricFiles)
    systemProperty("robolectric.offline", "true")
    systemProperty("robolectric.dependency.dir", layout.buildDirectory.dir("robolectric").get().asFile.path)
}

/** The SHA-256 of sherpa-onnx's library: it comes from a GitHub release, whose files its owner can change. */
val sherpaSha256 = "1a0408dd0b315e20c2f7a340476c56e5581e923f44e0dc38e9f7750640905efc"
val sherpaFile = configurations.detachedConfiguration(
    dependencies.create("com.k2fsa:sherpa-onnx:${libs.versions.sherpa.get()}@aar"),
)
val checkSherpa by tasks.registering {
    val files: FileCollection = sherpaFile
    val expected = sherpaSha256
    inputs.files(files)
    doLast {
        val hash = MessageDigest.getInstance("SHA-256").digest(files.singleFile.readBytes())
        val sha = hash.joinToString("") { "%02x".format(it) }
        check(sha == expected) { "sherpa-onnx is not the one this app was tried with: $sha" }
    }
}
tasks.named("preBuild") { dependsOn(checkSherpa) }
