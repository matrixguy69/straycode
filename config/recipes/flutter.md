---
id: flutter
name: App with Flutter
does: an app for phone, web or desktop in Dart, tried in the browser first
words: flutter, dart, pubspec
needs: flutter 3
files: pubspec.yaml
---
Show it in the browser; that needs no Android Studio or Visual Studio. New, in an empty folder (the name: lowercase and _ only):
create $ flutter create --platforms=web --project-name my_app .
Code is in lib/main.dart. Widgets nest; change state inside setState; wrap long content in ListView. Add packages so versions fit:
create $ flutter pub add shared_preferences
start $ flutter run -d web-server --web-port=8080
The page is at http://localhost:8080.
check $ flutter analyze
check $ flutter build web
check file build/web/index.html
For Android later: flutter create --platforms=android . (needs Android Studio).
if "A RenderFlex overflowed": use Expanded or a scroll view.
if "Target of URI doesn't exist": run flutter pub get, or the package is missing in pubspec.yaml.
if "setState() called after dispose": check mounted first.
if "Unable to find git": install Git.
if "is not a valid": the project name has capitals, spaces or -.
person: Install Git (winget id Git.Git), then Flutter from https://docs.flutter.dev/install/manual (no official winget id): unpack to a folder without spaces and add its bin folder to PATH. Store publishing needs their own paid accounts.
