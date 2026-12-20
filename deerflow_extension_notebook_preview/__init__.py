# Copyright (c) 2026 jabrailkhalil
# SPDX-License-Identifier: MIT

from deerflow_extension_api import extension


@extension(api="0.2.0", name="notebook-preview")
def install(registry, config):
    """Register this extension's contributions."""
