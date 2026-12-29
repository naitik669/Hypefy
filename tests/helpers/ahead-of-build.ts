/**
 * Native parts in the code that the app on people's phones does not have yet.
 *
 * The rule was one or the other: add a native part and the version moves with
 * it. But a build costs an hour and an install, so a part can be written and
 * merged before the build that carries it. That is safe only while nothing
 * loads it unasked, which tests/native-modules-lazy.test.ts holds for every
 * name here. When the version moves, the names move to NATIVE_BUILD in
 * tests/mobile-notifications.test.ts.
 */
export const AHEAD_OF_BUILD = ["expo-iap", "react-native-google-mobile-ads"];
