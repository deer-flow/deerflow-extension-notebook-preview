# Copyright (c) 2026 jabrailkhalil
# SPDX-License-Identifier: MIT

"""Show saved Jupyter outputs without a notebook server."""

from pathlib import Path

from deerflow_extension_api import extension
from deerflow_extension_api.plugins import BrowserAssets, PluginContribution


@extension(api="0.2.3", name="notebook-preview")
def install(registry, config):
    enabled = config.get("enabled", True)
    if type(enabled) is not bool:
        raise ValueError("enabled must be a boolean")
    preview = PluginContribution(
        namespace="notebook-preview",
        title="Notebook preview / 笔记本预览",
        description="Read notebook cells with saved text and PNG outputs.",
        enabled=enabled,
        frontend=BrowserAssets(module="notebook-preview", root=Path(__file__).parent),
    )
    if not registry.plugin(preview):
        raise RuntimeError("The host does not support browser previews.")
