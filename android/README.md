# Android WebView 壳

`src/com/dsh/trainparty/MainActivity.java` 是本地网页的 Android 包装；`res/` 是应用图标、主题和字符串资源。网页源码仍由仓库根目录提供，构建时会复制到 APK 的 `assets/`。

## 构建

需要：

- JDK（`javac`/`java`）
- Android SDK build-tools 与 platform（脚本默认寻找 `platforms/android-35/android.jar` 和 `platforms/android-34/android.jar`）
- Python 3

示例（未签名）：

```bash
ANDROID_HOME=/opt/android-sdk tools/build_android.sh
```

产物在 `build/android/`。脚本默认优先使用 SDK 的构建工具；如果本机的 `aapt2` 无法读取平台资源包，可显式设置 `AAPT2` 与 `AAPT_PLATFORM_JAR`。

签名是可选的，仓库不包含任何签名密钥。使用自己的密钥时设置：

```bash
APK_KEYSTORE=/path/to/your.keystore \
APK_KEY_ALIAS=your-key-alias \
APK_KEYSTORE_PASS='...' \
APK_KEY_PASS='...' \
tools/build_android.sh
```

`MainActivity` 不需要互联网权限；网页资源的 `assets/` 会在构建时从仓库根目录复制。
