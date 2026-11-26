import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execSync } from 'node:child_process';

const root = process.cwd();
const androidDir = path.join(root, 'android');

const jdk21 = path.join(os.homedir(), '.gradle', 'jdks', 'temurin-21', 'Contents', 'Home');
const defaultJbr = '/Applications/Android Studio.app/Contents/jbr/Contents/Home';
const defaultSdk = path.join(os.homedir(), 'Library', 'Android', 'sdk');

const env = { ...process.env };
env.GRADLE_OPTS = `${env.GRADLE_OPTS || ''} -Djava.net.preferIPv4Stack=true`.trim();
if (!env.JAVA_HOME) {
  if (fs.existsSync(jdk21)) {
    env.JAVA_HOME = jdk21;
  } else if (fs.existsSync(defaultJbr)) {
    env.JAVA_HOME = defaultJbr;
  }
}
if (!env.ANDROID_HOME && fs.existsSync(defaultSdk)) {
  env.ANDROID_HOME = defaultSdk;
  env.ANDROID_SDK_ROOT = defaultSdk;
}

if (env.ANDROID_HOME) {
  const localProps = path.join(androidDir, 'local.properties');
  const escaped = env.ANDROID_HOME.replace(/\\/g, '\\\\');
  fs.writeFileSync(localProps, `sdk.dir=${escaped}\n`, 'utf8');
}

const gradlew = process.platform === 'win32' ? 'gradlew.bat' : './gradlew';
execSync(`${gradlew} assembleDebug --no-daemon`, {
  cwd: androidDir,
  stdio: 'inherit',
  env,
});

const apkPath = path.join(androidDir, 'app', 'build', 'outputs', 'apk', 'debug', 'app-debug.apk');
if (fs.existsSync(apkPath)) {
  const stats = fs.statSync(apkPath);
  console.log(`APK_BUILT: ${apkPath} (${(stats.size / (1024 * 1024)).toFixed(2)} MB)`);
} else {
  throw new Error('Expected app-debug.apk was not found after Gradle build.');
}
