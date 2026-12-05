import { DatabaseSync } from 'node:sqlite';

export function openCheckpoints(path:string) {
  const db=new DatabaseSync(path);
  db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; CREATE TABLE IF NOT EXISTS room_checkpoint (id INTEGER PRIMARY KEY CHECK (id = 1), state TEXT NOT NULL)');
  const read=db.prepare('SELECT state FROM room_checkpoint WHERE id=1');
  const write=db.prepare('INSERT INTO room_checkpoint (id,state) VALUES (1,?) ON CONFLICT(id) DO UPDATE SET state=excluded.state');
  return {
    load():unknown {
      const result=read.get();
      return result?JSON.parse(String(result.state)):undefined;
    },
    commit(value:unknown) {write.run(JSON.stringify(value));},
    close() {db.close();},
  };
}
