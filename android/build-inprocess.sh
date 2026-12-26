#!/bin/bash
set -u
cd "$(dirname "$0")"
export JAVA_HOME=/home/hatch/workspace/tools/android/jdk-17.0.21.1+2
export ANDROID_HOME=/home/hatch/workspace/tools/android/sdk
export GRADLE_USER_HOME=/home/hatch/workspace/tools/android/gradle-home
export LANG=C.UTF-8
# ensure relay
if ! (exec 3<>/dev/tcp/127.0.0.1/18080) 2>/dev/null; then
  nohup python3 /home/hatch/workspace/tools/android/proxy-relay.py >/tmp/proxy-relay.log 2>&1 &
  sleep 1
fi
unset JAVA_TOOL_OPTIONS GRADLE_OPTS http_proxy https_proxy HTTP_PROXY HTTPS_PROXY all_proxy ALL_PROXY
OPTS="--add-opens=java.base/java.lang=ALL-UNNAMED --add-opens=java.base/java.lang.invoke=ALL-UNNAMED --add-opens=java.base/java.util=ALL-UNNAMED --add-opens=java.prefs/java.util.prefs=ALL-UNNAMED --add-exports=jdk.compiler/com.sun.tools.javac.api=ALL-UNNAMED --add-exports=jdk.compiler/com.sun.tools.javac.util=ALL-UNNAMED --add-opens=java.base/java.nio.charset=ALL-UNNAMED --add-opens=java.base/java.net=ALL-UNNAMED --add-opens=java.base/java.util.concurrent.atomic=ALL-UNNAMED --add-opens=java.xml/javax.xml.namespace=ALL-UNNAMED -Xmx1536m -Dfile.encoding=UTF-8 -Duser.country= -Duser.language=en -Duser.variant= -Djava.net.preferIPv4Stack=true"
exec "$JAVA_HOME/bin/java" $OPTS \
  -cp /home/hatch/workspace/tools/android/gradle-8.11.1/lib/gradle-launcher-8.11.1.jar \
  org.gradle.launcher.GradleMain --no-daemon \
  -Dorg.gradle.daemon=false \
  -Dorg.gradle.jvmargs="$OPTS" "$@"
