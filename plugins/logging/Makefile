PLUGIN_NAME := logging
SHELL := /bin/bash

CURRENT_BRANCH := $(shell git rev-parse --abbrev-ref HEAD 2>/dev/null || echo unknown)
SHORT_COMMIT_HASH := $(shell git rev-parse --short HEAD 2>/dev/null || echo unknown)

ifeq ($(CURRENT_BRANCH),main)
DEFAULT_TAG := latest
else
DEFAULT_TAG := git-$(SHORT_COMMIT_HASH)
endif

IMAGE ?= steigr/console-logging-plugin
TAG ?= $(DEFAULT_TAG)
DOCKERFILE ?= Dockerfile
BUILD_CONTEXT ?= .
PLATFORMS ?= linux/amd64,linux/arm64
BUILDER ?= multiarch-builder
IMAGE_REF := $(IMAGE):$(TAG)

# docker (buildx) by default; DOCKER_CMD=podman builds and pushes the
# manifest list with podman instead.
DOCKER_CMD ?= docker

.DEFAULT_GOAL := push

.PHONY: builder build push print-image

## builder: create the multi-platform buildx builder if it doesn't exist yet (docker only; podman needs no separate builder)
builder:
ifneq ($(DOCKER_CMD),podman)
	@docker buildx inspect $(BUILDER) >/dev/null 2>&1 || \
	  docker buildx create --name $(BUILDER) --driver docker-container --bootstrap
endif

## build: build the image for all PLATFORMS (does not push; loads only for a single platform)
build: builder
ifeq ($(DOCKER_CMD),podman)
	-podman manifest rm $(IMAGE_REF) 2>/dev/null || true
	-podman rmi -f $(IMAGE_REF) 2>/dev/null || true
	podman build --progress=plain --platform=$(PLATFORMS) --file=$(DOCKERFILE) --build-arg=PLUGIN_NAME=$(PLUGIN_NAME) --manifest=$(IMAGE_REF) $(BUILD_CONTEXT)
else
	docker buildx build --builder=$(BUILDER) --progress=plain --platform=$(PLATFORMS) --file=$(DOCKERFILE) --build-arg=PLUGIN_NAME=$(PLUGIN_NAME) --tag=$(IMAGE_REF) $(BUILD_CONTEXT)
endif

## push: build the image for all PLATFORMS and push the resulting manifest list
# podman's `buildx build` compat shim doesn't support --push for multi-platform output; push via `podman manifest` instead.
push: builder
ifeq ($(DOCKER_CMD),podman)
	-podman manifest rm $(IMAGE_REF) 2>/dev/null || true
	-podman rmi -f $(IMAGE_REF) 2>/dev/null || true
	podman build --progress=plain --platform=$(PLATFORMS) --file=$(DOCKERFILE) --build-arg=PLUGIN_NAME=$(PLUGIN_NAME) --manifest=$(IMAGE_REF) $(BUILD_CONTEXT)
	podman manifest push --all $(IMAGE_REF) docker://$(IMAGE_REF)
else
	docker buildx build --builder=$(BUILDER) --progress=plain --platform=$(PLATFORMS) --file=$(DOCKERFILE) --build-arg=PLUGIN_NAME=$(PLUGIN_NAME) --tag=$(IMAGE_REF) --push $(BUILD_CONTEXT)
endif

print-image:
	@echo $(IMAGE_REF)
