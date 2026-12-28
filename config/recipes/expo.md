---
id: expo
name: Phone app with Expo
does: an app for Android and iPhone from one project, tried in the browser first
words: phone, mobile, android, ios, iphone, expo, apk, reactnative
needs: node 22.13
files: app.json, app.config.js, app.config.ts
---
New, in an empty folder:
create $ npx -y create-expo-app@latest . --template default --yes
Show it in the browser first; no Android Studio is needed:
start $ npx expo start --web
The page is at http://localhost:8081.
check $ npx expo export --platform web
check file dist/index.html
Know: screens are files in the app folder (in newer templates src/app). There is no HTML: use View, Text, Pressable, Image and StyleSheet from react-native; every text stands in a Text. Add packages only like this, so the versions fit:
create $ npx expo install expo-haptics
Say honestly that camera, notifications and haptics are different or missing in the browser.
if "Text strings must be rendered": a bare text or a space stands outside of Text.
if "Unable to resolve": install it with npx expo install, or the path is wrong.
if "It looks like you're trying to use web support": run npx expo install react-dom react-native-web.
if "Port 8081": it runs already. Use check_programs.
person: To try it on a phone: install Expo Go there, same Wi-Fi, run npx expo start in a terminal and scan the code. Publishing needs their own paid store accounts.
