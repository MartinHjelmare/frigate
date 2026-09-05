import asyncio
import threading
from unittest.mock import MagicMock, patch

from frigate.test.http_api.base_http_test import AuthTestClient, BaseTestHttp


class TestHttpCameraPtzInfo(BaseTestHttp):
    def setUp(self):
        super().setUp([])
        self.app = super().create_app()

    def test_camera_ptz_info_times_out_when_onvif_hangs(self):
        """A camera that never answers the ONVIF request must not block the
        event loop forever; camera_ptz_info bounds the wait with
        asyncio.wait_for and returns a 504 instead of hanging."""
        camera = "front_door"

        # Mimic OnvifController's dedicated event loop running in its own
        # thread; get_camera_info is scheduled onto it via
        # run_coroutine_threadsafe.
        onvif_loop = asyncio.new_event_loop()
        loop_thread = threading.Thread(target=onvif_loop.run_forever, daemon=True)
        loop_thread.start()

        async def hang_forever(_camera_name: str):
            await asyncio.Event().wait()

        onvif = MagicMock()
        onvif.loop = onvif_loop
        onvif.get_camera_info = hang_forever
        self.app.onvif = onvif

        try:
            with patch("frigate.api.media.PTZ_INFO_TIMEOUT", 0.2):
                with AuthTestClient(self.app) as client:
                    response = client.get(f"/{camera}/ptz/info")

            assert response.status_code == 504
            body = response.json()
            assert body["success"] is False
        finally:
            onvif_loop.call_soon_threadsafe(onvif_loop.stop)
            loop_thread.join(timeout=2)
            onvif_loop.close()
