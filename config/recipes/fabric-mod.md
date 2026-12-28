---
id: fabric-mod
name: Minecraft mod with Fabric
does: a mod for Minecraft Java Edition with new items, blocks or behaviour
words: minecraft, fabric, mod, modding
needs: java 25
files: gradle.properties
---
For simple rules or commands a datapack is enough (recipe datapack). Java Edition only.
In an empty folder, take Fabric's official example (free to use):
create $ git clone https://github.com/FabricMC/fabric-example-mod.git .
Read gradle.properties (it names the Minecraft version), build.gradle and src/main/resources/fabric.mod.json. Rename modid and the package everywhere together. Code goes in src/main/java, pictures and models in src/main/resources/assets/<modid>. Method names change between versions: copy from docs.fabricmc.net for this version, do not guess.
The first build downloads a lot and takes long:
check $ ./gradlew build
The mod is the jar in build/libs without "sources" in its name.
check file gradle.properties
if "invalid source release" or "requires Java": Java is too old. Java 25 is needed.
if "JAVA_HOME": the person restarts Straycode after installing Java.
if "cannot find symbol": that name is from another version.
if "Could not resolve": the internet or a version in gradle.properties is wrong.
person: Needs Java 25 (winget id EclipseAdoptium.Temurin.25.JDK), Git (Git.Git) and their own copy of Minecraft Java. Install Fabric Loader from fabricmc.net, put the jar and Fabric API into .minecraft/mods. Minecraft's EULA applies.
