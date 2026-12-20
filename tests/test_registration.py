from deerflow_extension_notebook_preview import install


def test_starter_installs_without_contributions():
    assert install(object(), {}) is None
