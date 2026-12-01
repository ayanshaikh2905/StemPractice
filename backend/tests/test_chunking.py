import numpy as np
import pytest

from app.services.separation.chunking import chunk_bounds, process_in_chunks


def identity(chunk):
    return {"a": chunk.copy(), "b": chunk * 2}


@pytest.mark.parametrize("total", [5, 100, 399, 400, 401, 1000, 1234])
def test_identity_round_trip(total):
    rng = np.random.default_rng(0)
    samples = rng.standard_normal((2, total)).astype(np.float32)

    # sample_rate=100 makes chunk=100 frames and overlap=20 frames.
    out = process_in_chunks(samples, 100, chunk_sec=1.0, overlap_sec=0.2, fn=identity)

    np.testing.assert_allclose(out["a"], samples, atol=1e-5)
    np.testing.assert_allclose(out["b"], samples * 2, atol=1e-5)


def test_chunks_cover_everything_with_overlap():
    bounds = chunk_bounds(total=1000, chunk=300, overlap=50)
    assert bounds[0][0] == 0
    assert bounds[-1][1] == 1000
    for (_, prev_end), (next_start, _) in zip(bounds, bounds[1:]):
        assert prev_end - next_start == 50


def test_progress_reports_each_chunk():
    seen = []
    samples = np.zeros((2, 1000), dtype=np.float32)
    process_in_chunks(samples, 100, 3.0, 0.5, identity, progress=lambda f, _n: seen.append(f))
    assert seen == sorted(seen)
    assert seen[-1] == 1.0
    assert len(seen) == len(chunk_bounds(1000, 300, 50))
