from sqlalchemy import create_engine, inspect, text

from app.db import init_db


def test_init_db_drops_the_removed_spotify_table(tmp_path):
    # Databases from before Spotify linking was removed still have this table.
    url = f"sqlite:///{(tmp_path / 'old.db').as_posix()}"
    old = create_engine(url)
    with old.begin() as connection:
        connection.execute(text("CREATE TABLE spotify_links (song_id VARCHAR(32) PRIMARY KEY)"))
    old.dispose()

    engine = init_db(url)

    tables = inspect(engine).get_table_names()
    assert "spotify_links" not in tables
    assert "songs" in tables
