const fs = require('fs');
const path = require('path');
const {
  withAndroidManifest,
  withAppBuildGradle,
  withDangerousMod,
  withMainApplication,
} = require('@expo/config-plugins');

const KOTLIN_FILES = [
  'JarvisVoiceModule.kt',
  'JarvisWakeWordService.kt',
  'JarvisWakeWordModule.kt',
  'JarvisAlarmScheduler.kt',
  'JarvisAlarmReceiver.kt',
  'JarvisBootReceiver.kt',
  'JarvisReminderRestoreWorker.kt',
  'JarvisAlarmModule.kt',
  'JarvisOcrModule.kt',
  'JarvisShareModule.kt',
  'JarvisPackage.kt',
];

function ensurePermission(manifest, permissionName) {
  if (!manifest.manifest['uses-permission']) {
    manifest.manifest['uses-permission'] = [];
  }
  const exists = manifest.manifest['uses-permission'].some(
    (item) => item?.$?.['android:name'] === permissionName
  );
  if (!exists) {
    manifest.manifest['uses-permission'].push({
      $: { 'android:name': permissionName },
    });
  }
}

function ensureQueryIntent(manifest, actionName) {
  if (!manifest.manifest.queries) {
    manifest.manifest.queries = [{}];
  }
  const queries = manifest.manifest.queries[0];
  if (!queries.intent) {
    queries.intent = [];
  }
  const exists = queries.intent.some((intent) =>
    intent?.action?.some((a) => a?.$?.['android:name'] === actionName)
  );
  if (!exists) {
    queries.intent.push({
      action: [{ $: { 'android:name': actionName } }],
    });
  }
}

function withJarvisNative(config) {
  // 1. AndroidManifest modifications
  config = withAndroidManifest(config, (modConfig) => {
    const manifest = modConfig.modResults;

    [
      'android.permission.RECORD_AUDIO',
      'android.permission.POST_NOTIFICATIONS',
      'android.permission.FOREGROUND_SERVICE',
      'android.permission.FOREGROUND_SERVICE_MICROPHONE',
      'android.permission.RECEIVE_BOOT_COMPLETED',
      'android.permission.SCHEDULE_EXACT_ALARM',
      'android.permission.WAKE_LOCK',
      'android.permission.USE_BIOMETRIC',
      'android.permission.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS',
    ].forEach((p) => ensurePermission(manifest, p));

    // Required on Android 11+ for SpeechRecognizer & TextToSpeech discovery
    ensureQueryIntent(manifest, 'android.speech.RecognitionService');
    ensureQueryIntent(manifest, 'android.intent.action.TTS_SERVICE');

    const application = manifest.manifest.application?.[0];
    if (!application) return modConfig;

    // Wake-word foreground microphone service
    if (!application.service) application.service = [];
    const wakeServiceName = '.jarvisnative.JarvisWakeWordService';
    if (!application.service.some((s) => s?.$?.['android:name'] === wakeServiceName)) {
      application.service.push({
        $: {
          'android:name': wakeServiceName,
          'android:enabled': 'true',
          'android:exported': 'false',
          'android:foregroundServiceType': 'microphone',
        },
      });
    }

    // Receivers: Alarm + Boot
    if (!application.receiver) application.receiver = [];
    const alarmReceiverName = '.jarvisnative.JarvisAlarmReceiver';
    if (!application.receiver.some((r) => r?.$?.['android:name'] === alarmReceiverName)) {
      application.receiver.push({
        $: {
          'android:name': alarmReceiverName,
          'android:enabled': 'true',
          'android:exported': 'false',
        },
      });
    }

    const bootReceiverName = '.jarvisnative.JarvisBootReceiver';
    if (!application.receiver.some((r) => r?.$?.['android:name'] === bootReceiverName)) {
      application.receiver.push({
        $: {
          'android:name': bootReceiverName,
          'android:enabled': 'true',
          'android:exported': 'true',
        },
        'intent-filter': [
          {
            action: [
              { $: { 'android:name': 'android.intent.action.BOOT_COMPLETED' } },
              { $: { 'android:name': 'android.intent.action.MY_PACKAGE_REPLACED' } },
              { $: { 'android:name': 'android.intent.action.TIMEZONE_CHANGED' } },
            ],
          },
        ],
      });
    }

    // Add Share Intent filters on MainActivity
    const mainActivity = application.activity?.find(
      (a) => a?.$?.['android:name'] === '.MainActivity'
    );
    if (mainActivity) {
      if (!mainActivity['intent-filter']) mainActivity['intent-filter'] = [];
      const hasShareFilter = mainActivity['intent-filter'].some((f) =>
        f?.action?.some((act) => act?.$?.['android:name'] === 'android.intent.action.SEND')
      );
      if (!hasShareFilter) {
        mainActivity['intent-filter'].push({
          action: [{ $: { 'android:name': 'android.intent.action.SEND' } }],
          category: [{ $: { 'android:name': 'android.intent.category.DEFAULT' } }],
          data: [
            { $: { 'android:mimeType': 'text/*' } },
            { $: { 'android:mimeType': 'image/*' } },
            { $: { 'android:mimeType': 'application/pdf' } },
          ],
        });
      }
    }

    return modConfig;
  });

  // 2. Add ML Kit & WorkManager Gradle dependencies
  config = withAppBuildGradle(config, (modConfig) => {
    let contents = modConfig.modResults.contents;
    const mlkitDep = `implementation("com.google.mlkit:text-recognition:16.0.1")`;
    const workDep = `implementation("androidx.work:work-runtime-ktx:2.10.0")`;

    if (!contents.includes('com.google.mlkit:text-recognition')) {
      contents = contents.replace(
        /dependencies\s*\{/,
        `dependencies {\n    ${mlkitDep}\n    ${workDep}`
      );
    }
    modConfig.modResults.contents = contents;
    return modConfig;
  });

  // 3. Copy Kotlin native modules
  config = withDangerousMod(config, [
    'android',
    async (modConfig) => {
      const projectRoot = modConfig.modRequest.projectRoot;
      const platformProjectRoot = modConfig.modRequest.platformProjectRoot;
      const packageName = modConfig.android?.package || 'com.jarvis.assistant';
      const packagePath = packageName.replace(/\./g, path.sep);

      const srcDir = path.join(projectRoot, 'plugins', 'android-native');
      const destDir = path.join(
        platformProjectRoot,
        'app',
        'src',
        'main',
        'java',
        packagePath,
        'jarvisnative'
      );
      fs.mkdirSync(destDir, { recursive: true });

      for (const fileName of KOTLIN_FILES) {
        const srcFile = path.join(srcDir, fileName);
        const destFile = path.join(destDir, fileName);
        if (fs.existsSync(srcFile)) {
          let content = fs.readFileSync(srcFile, 'utf8');
          content = content.replace(
            /^package\s+com\.jarvis\.assistant\.jarvisnative/m,
            `package ${packageName}.jarvisnative`
          );
          fs.writeFileSync(destFile, content, 'utf8');
        }
      }
      return modConfig;
    },
  ]);

  // 4. Register JarvisPackage in MainApplication.kt
  config = withMainApplication(config, (modConfig) => {
    const packageName = modConfig.android?.package || 'com.jarvis.assistant';
    let contents = modConfig.modResults.contents;
    const importLine = `import ${packageName}.jarvisnative.JarvisPackage`;

    if (!contents.includes(importLine)) {
      contents = contents.replace(/^(package\s+[^\n]+\n)/, `$1\n${importLine}\n`);
    }
    if (!contents.includes('JarvisPackage()')) {
      contents = contents.replace(
        /PackageList\(this\)\.packages\.apply\s*\{/,
        `PackageList(this).packages.apply {\n              add(JarvisPackage())`
      );
    }

    modConfig.modResults.contents = contents;
    return modConfig;
  });

  return config;
}

module.exports = withJarvisNative;
