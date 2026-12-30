#!/usr/bin/env bash
# 用法：run-server.sh <webui 目录>   —— 全部数据落在沙箱目录，端口 53981
W=$(cygpath -w /tmp/lf-e2e/data)
export LABELFRAME_SERVER_LISTEN=http://127.0.0.1:53981
export LABELFRAME_SERVER_DB="$W\server.db"
export LABELFRAME_SERVER_TEMPLATES_DB="$W\templates.db"
export LABELFRAME_SERVER_LOGS_DB="$W\logs.db"
export LABELFRAME_SERVER_LOG_FILE="$W\server.log"
export LABELFRAME_SERVER_CLIENT_PACKAGES="$W\client-packages"
export LABELFRAME_SERVER_PDA_PACKAGES="$W\pda-packages"
export LABELFRAME_SERVER_PLUGIN_PACKAGES="$W\plugin-packages"
export LABELFRAME_SERVER_WEB_UI="$(cygpath -w "$1")"
exec dotnet "$(cygpath -w /c/work/OpenCode/LabelFrame/src/LabelFrame.Server/bin/Debug/net10.0/LabelFrame.Server.dll)"
