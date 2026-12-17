// Windows builds exceed 260-character object paths for React Native codegen libraries.
// The SDK's CMake 3.22.1 ships Ninja 1.10, which is not long-path aware; a newer SDK CMake
// (auto-installed by the Android Gradle Plugin) ships a Ninja that is. Runtime behaviour is unchanged.
const { withAppBuildGradle } = require('expo/config-plugins');

const CMAKE_VERSION = '3.31.6';

module.exports = function withShortCmakeObjectPaths(config) {
  return withAppBuildGradle(config, (cfg) => {
    let s = cfg.modResults.contents;
    if (!s.includes(`version "${CMAKE_VERSION}"`)) {
      s = s.replace(/\nandroid\s*\{/, `\nandroid {\n    externalNativeBuild {\n        cmake {\n            version "${CMAKE_VERSION}"\n        }\n    }`);
    }
    cfg.modResults.contents = s;
    return cfg;
  });
};
