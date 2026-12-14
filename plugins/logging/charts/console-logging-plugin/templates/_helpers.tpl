{{/*
Expand the name of the chart.
*/}}
{{- define "console-logging-plugin.name" -}}
{{- default .Chart.Name .Values.nameOverride | trunc 63 | trimSuffix "-" }}
{{- end }}

{{/*
Create a default fully qualified app name.
We truncate at 63 chars because some Kubernetes name fields are limited to this (by the DNS naming spec).
If release name contains chart name it will be used as a full name.
*/}}
{{- define "console-logging-plugin.fullname" -}}
{{- if .Values.fullnameOverride }}
{{- .Values.fullnameOverride | trunc 63 | trimSuffix "-" }}
{{- else }}
{{- $name := default .Chart.Name .Values.nameOverride }}
{{- if contains $name .Release.Name }}
{{- .Release.Name | trunc 63 | trimSuffix "-" }}
{{- else }}
{{- printf "%s-%s" .Release.Name $name | trunc 63 | trimSuffix "-" }}
{{- end }}
{{- end }}
{{- end }}

{{/*
Create chart name and version as used by the chart label.
*/}}
{{- define "console-logging-plugin.chart" -}}
{{- printf "%s-%s" .Chart.Name .Chart.Version | replace "+" "_" | trunc 63 | trimSuffix "-" }}
{{- end }}

{{/*
Common labels
*/}}
{{- define "console-logging-plugin.labels" -}}
helm.sh/chart: {{ include "console-logging-plugin.chart" . }}
{{ include "console-logging-plugin.selectorLabels" . }}
{{- if .Chart.AppVersion }}
app.kubernetes.io/version: {{ .Chart.AppVersion | quote }}
{{- end }}
app.kubernetes.io/managed-by: {{ .Release.Service }}
{{- end }}

{{/*
Selector labels
*/}}
{{- define "console-logging-plugin.selectorLabels" -}}
app.kubernetes.io/name: {{ include "console-logging-plugin.name" . }}
app.kubernetes.io/instance: {{ include "console-logging-plugin.instance" . }}
{{- end }}

{{/*
Create the name of the service account to use
*/}}
{{- define "console-logging-plugin.serviceAccountName" -}}
{{- if .Values.serviceAccount.create }}
{{- default (include "console-logging-plugin.fullname" .) .Values.serviceAccount.name }}
{{- else }}
{{- default "default" .Values.serviceAccount.name }}
{{- end }}
{{- end }}

{{/*
Value of the app.kubernetes.io/instance label, which every selector includes:
the release name unless instanceOverride pins it. A parent chart (e.g.
openshift-console-stack) sets it to the release name this chart had when it
was installed on its own, since Deployment/DaemonSet selectors are immutable.
*/}}
{{- define "console-logging-plugin.instance" -}}
{{- default .Release.Name .Values.instanceOverride | trunc 63 | trimSuffix "-" }}
{{- end }}

{{- define "console-logging-plugin.maskedDirectories" -}}
{{- $paths := list -}}
{{- range .Values.nodeLogsApi.journalctl.maskDirs -}}
{{- $paths = append $paths (printf "%s/%s" (trimSuffix "/" $.Values.nodeLogsApi.journalctl.usrDir) .) -}}
{{- end -}}
{{- join "," $paths -}}
{{- end }}
