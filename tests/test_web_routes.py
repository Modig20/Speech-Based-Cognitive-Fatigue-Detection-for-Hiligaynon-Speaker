from fastapi.testclient import TestClient

import main


client = TestClient(main.app)


def test_public_pages_render():
    for path in ("/", "/collect", "/diagnose"):
        response = client.get(path)
        assert response.status_code == 200
        assert "text/html" in response.headers["content-type"]


def test_static_asset_serves():
    response = client.get("/static/app.css")
    assert response.status_code == 200
    assert "portal-card" in response.text
