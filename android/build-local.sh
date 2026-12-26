#!/bin/bash
# Local Gradle build without daemon fork (daemon socket does not work in this VM).
set -u
cd "$(dirname "$0")"
export JAVA_HOME=/home/hatch/workspace/tools/android/jdk-17.0.21.1+2
export ANDROID_HOME=/home/hatch/workspace/tools/android/sdk
export GRADLE_USER_HOME=/home/hatch/workspace/tools/android/gradle-home
export LANG=C.UTF-8
# Gradle/Java cannot auth-tunnel through the egress proxy; run a local
# unauthenticated relay (127.0.0.1:18080) that adds auth upstream.
if ! (exec 3<>/dev/tcp/127.0.0.1/18080) 2>/dev/null; then
  nohup python3 /home/hatch/workspace/tools/android/proxy-relay.py >/tmp/proxy-relay.log 2>&1 &
  sleep 1
fi
python3 - <<'PY'
import os
lines = []
for proto in ('http', 'https'):
    lines += [f"systemProp.{proto}.proxyHost=127.0.0.1",
              f"systemProp.{proto}.proxyPort=18080",
              f"systemProp.{proto}.nonProxyHosts=localhost|127.0.0.1"]
path = os.path.join(os.environ['GRADLE_USER_HOME'], 'gradle.properties')
open(path, 'w').write("\n".join(lines) + "\n")
os.chmod(path, 0o600)
PY
unset JAVA_TOOL_OPTIONS GRADLE_OPTS http_proxy https_proxy HTTP_PROXY HTTPS_PROXY all_proxy ALL_PROXY
exec "$JAVA_HOME/bin/java" \
  --add-opens=java.base/java.lang=ALL-UNNAMED \
  --add-opens=java.base/java.lang.invoke=ALL-UNNAMED \
  --add-opens=java.base/java.util=ALL-UNNAMED \
  --add-opens=java.prefs/java.util.prefs=ALL-UNNAMED \
  --add-exports=jdk.compiler/com.sun.tools.javac.api=ALL-UNNAMED \
  --add-exports=jdk.compiler/com.sun.tools.javac.util=ALL-UNNAMED \
  --add-opens=java.base/java.nio.charset=ALL-UNNAMED \
  --add-opens=java.base/java.net=ALL-UNNAMED \
  --add-opens=java.base/java.util.concurrent.atomic=ALL-UNNAMED \
  --add-opens=java.xml/javax.xml.namespace=ALL-UNNAMED \
  -Xmx1536m -Dfile.encoding=UTF-8 -Duser.country= -Duser.language=en -Duser.variant= -Djava.net.preferIPv4Stack=true \
  -cp /home/hatch/workspace/tools/android/gradle-8.11.1/lib/gradle-launcher-8.11.1.jar \
  org.gradle.launcher.GradleMain --no-daemon \
  -Dorg.gradle.jvmargs="-Xmx1536m -Dfile.encoding=UTF-8 -Duser.country= -Duser.language=en -Duser.variant= -Djava.net.preferIPv4Stack=true" "$@"
