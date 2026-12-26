from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from pathlib import Path
from datetime import datetime, timezone, timedelta
import sqlite3, os, threading, time, hashlib, hmac, json, secrets, uuid

ROOT = Path(os.environ.get("NYA_TASKS_DATA_DIR") or (Path(os.environ.get("ProgramData", r"C:\ProgramData")) / "NyA" / "Tasks"))
ROOT.mkdir(parents=True, exist_ok=True)
DB = ROOT / "nya-tasks.sqlite3"
app = FastAPI(title="NyA Tasks API", docs_url=None, redoc_url=None)
origins = [x.strip() for x in os.environ.get("NYA_TASKS_CORS_ORIGINS", "https://erickramonsanchez8-maker.github.io,http://localhost:8000").split(",") if x.strip()]
app.add_middleware(CORSMiddleware, allow_origins=origins, allow_credentials=False, allow_methods=["GET", "POST", "PATCH", "OPTIONS"], allow_headers=["Authorization", "Content-Type"])

def now(): return datetime.now(timezone.utc).isoformat()
def db():
    con = sqlite3.connect(DB, timeout=30)
    con.row_factory = sqlite3.Row
    con.execute("PRAGMA foreign_keys=ON")
    con.execute("PRAGMA journal_mode=WAL")
    return con

def initialize():
    with db() as con:
        con.executescript("""
        CREATE TABLE IF NOT EXISTS clients(id TEXT PRIMARY KEY,name TEXT NOT NULL, input_type TEXT NOT NULL DEFAULT 'task', destination TEXT NOT NULL DEFAULT 'NyA Tasks',active INTEGER NOT NULL DEFAULT 1);
        CREATE TABLE IF NOT EXISTS task_users(id TEXT PRIMARY KEY,username TEXT NOT NULL UNIQUE,display_name TEXT NOT NULL,password_hash TEXT NOT NULL,role TEXT NOT NULL DEFAULT 'member' CHECK(role IN ('admin','member')),active INTEGER NOT NULL DEFAULT 1,created_at TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS task_sessions(token_hash TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES task_users(id),expires_at TEXT NOT NULL,created_at TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS tasks(id TEXT PRIMARY KEY,title TEXT NOT NULL,description TEXT NOT NULL DEFAULT '',client_id TEXT REFERENCES clients(id),assignee_id TEXT REFERENCES task_users(id),due_date TEXT,priority TEXT NOT NULL DEFAULT 'media' CHECK(priority IN ('baja','media','alta','urgente')),status TEXT NOT NULL DEFAULT 'pendiente' CHECK(status IN ('pendiente','en_proceso','en_revision','terminado')),created_by TEXT NOT NULL REFERENCES task_users(id),updated_by TEXT NOT NULL REFERENCES task_users(id),created_at TEXT NOT NULL,updated_at TEXT NOT NULL,completed_at TEXT);
        CREATE INDEX IF NOT EXISTS idx_tasks_due ON tasks(due_date); CREATE INDEX IF NOT EXISTS idx_tasks_assignee_status ON tasks(assignee_id,status);
        CREATE TABLE IF NOT EXISTS task_subtasks(id TEXT PRIMARY KEY,task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,title TEXT NOT NULL,is_done INTEGER NOT NULL DEFAULT 0,position INTEGER NOT NULL DEFAULT 0,updated_by TEXT NOT NULL REFERENCES task_users(id),updated_at TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS task_comments(id TEXT PRIMARY KEY,task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,user_id TEXT NOT NULL REFERENCES task_users(id),body TEXT NOT NULL,created_at TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS task_events(id TEXT PRIMARY KEY,task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,user_id TEXT NOT NULL REFERENCES task_users(id),action TEXT NOT NULL,details_json TEXT NOT NULL DEFAULT '{}',created_at TEXT NOT NULL);
        CREATE INDEX IF NOT EXISTS idx_task_events_task_time ON task_events(task_id,created_at DESC); CREATE INDEX IF NOT EXISTS idx_task_comments_task_time ON task_comments(task_id,created_at);
        """)
        for row in [("diaz_camacho","Díaz Camacho"),("tano_guerrero","Tano Guerrero"),("transportes_catedral","Transportes La Catedral"),("cesar_valtierra","César Valtierra"),("david_quintero","David Quintero")]:
            con.execute("INSERT OR IGNORE INTO clients(id,name) VALUES(?,?)", row)

initialize()

BACKUPS = ROOT / "backups"
def create_database_backup():
    BACKUPS.mkdir(parents=True, exist_ok=True)
    target = BACKUPS / f"nya-tasks-{datetime.now().strftime('%Y%m%d-%H%M%S')}.sqlite3"
    source = sqlite3.connect(DB, timeout=30); destination = sqlite3.connect(target)
    try: source.backup(destination)
    finally: destination.close(); source.close()
    return target

def backup_loop():
    while True:
        try: print(f"NyA Tasks respaldo: {create_database_backup()}")
        except Exception as exc: print(f"No se pudo realizar el respaldo automático: {exc}")
        time.sleep(24 * 60 * 60)

@app.on_event("startup")
def start_backup_loop(): threading.Thread(target=backup_loop, name="nya-tasks-backups", daemon=True).start()

@app.get("/health")
def health(): return {"status":"ok","service":"NyA Tasks"}

@app.get("/api/clients")
def list_clients():
    with db() as con:
        return [dict(row) for row in con.execute("SELECT id,name FROM clients WHERE active=1 ORDER BY name").fetchall()]


PASSWORD_ITERATIONS = 310_000
SESSION_HOURS = 12

def password_hash(password: str) -> str:
    salt = secrets.token_bytes(16)
    digest = hashlib.pbkdf2_hmac('sha256', password.encode('utf-8'), salt, PASSWORD_ITERATIONS)
    return f"pbkdf2_sha256${PASSWORD_ITERATIONS}${salt.hex()}${digest.hex()}"

def password_matches(password: str, stored: str) -> bool:
    try:
        algo, rounds, salt, expected = stored.split('$')
        if algo != 'pbkdf2_sha256': return False
        actual = hashlib.pbkdf2_hmac('sha256', password.encode('utf-8'), bytes.fromhex(salt), int(rounds)).hex()
        return hmac.compare_digest(actual, expected)
    except (ValueError, TypeError):
        return False

def actor(request: Request):
    header = request.headers.get('authorization', '')
    if not header.startswith('Bearer '): raise HTTPException(401, 'Inicia sesión en NyA Tasks.')
    token_hash = hashlib.sha256(header[7:].encode()).hexdigest()
    with db() as con:
        row = con.execute("""SELECT u.id,u.username,u.display_name,u.role,u.active,s.expires_at
            FROM task_sessions s JOIN task_users u ON u.id=s.user_id WHERE s.token_hash=?""", (token_hash,)).fetchone()
    if not row or not row['active'] or row['expires_at'] <= now(): raise HTTPException(401, 'La sesión venció. Inicia sesión de nuevo.')
    return dict(row)

def require_admin(user):
    if user['role'] != 'admin': raise HTTPException(403, 'Esta acción requiere una cuenta administradora.')

def event(con, task_id, user_id, action, details=None):
    con.execute("INSERT INTO task_events(id,task_id,user_id,action,details_json,created_at) VALUES(?,?,?,?,?,?)",
        (str(uuid.uuid4()), task_id, user_id, action, json.dumps(details or {}, ensure_ascii=False), now()))

@app.get('/api/tasks/setup-status')
def tasks_setup_status():
    with db() as con:
        count = con.execute('SELECT COUNT(*) FROM task_users').fetchone()[0]
    return {'setup_required': count == 0}

@app.post('/api/tasks/setup')
async def tasks_setup(request: Request):
    body = await request.json()
    username = str(body.get('username','')).strip().lower()
    display_name = str(body.get('display_name','')).strip()
    password = str(body.get('password',''))
    if not username or not display_name or len(password) < 10:
        raise HTTPException(422, 'Indica nombre, usuario y una contraseña de al menos 10 caracteres.')
    try:
        with db() as con:
            con.execute('BEGIN IMMEDIATE')
            if con.execute('SELECT COUNT(*) FROM task_users').fetchone()[0]: raise HTTPException(409, 'NyA Tasks ya fue configurado.')
            user_id = str(uuid.uuid4()); stamp = now()
            con.execute('INSERT INTO task_users(id,username,display_name,password_hash,role,created_at) VALUES(?,?,?,?,?,?)',
                (user_id,username,display_name,password_hash(password),'admin',stamp))
    except sqlite3.IntegrityError:
        raise HTTPException(409, 'Ese usuario ya existe.')
    return {'ok': True, 'user_id': user_id}

@app.post('/api/tasks/login')
async def tasks_login(request: Request):
    body = await request.json(); username = str(body.get('username','')).strip().lower(); password = str(body.get('password',''))
    with db() as con:
        row = con.execute('SELECT * FROM task_users WHERE username=? AND active=1',(username,)).fetchone()
    if not row or not password_matches(password,row['password_hash']): raise HTTPException(401, 'Usuario o contraseña incorrectos.')
    token = secrets.token_urlsafe(40); stamp = now(); expires = (datetime.now(timezone.utc)+timedelta(hours=SESSION_HOURS)).isoformat()
    with db() as con:
        con.execute('INSERT INTO task_sessions(token_hash,user_id,expires_at,created_at) VALUES(?,?,?,?)',
            (hashlib.sha256(token.encode()).hexdigest(),row['id'],expires,stamp))
    return {'token': token, 'expires_at': expires, 'user': {'id':row['id'],'username':row['username'],'display_name':row['display_name'],'role':row['role']}}

@app.post('/api/tasks/logout')
def tasks_logout(request: Request):
    header = request.headers.get('authorization','')
    if header.startswith('Bearer '):
        token_hash = hashlib.sha256(header[7:].encode()).hexdigest()
        with db() as con: con.execute('DELETE FROM task_sessions WHERE token_hash=?',(token_hash,))
    return {'ok':True}

@app.get('/api/tasks/me')
def tasks_me(request: Request): return actor(request)

@app.get('/api/tasks/users')
def tasks_users(request: Request):
    actor(request)
    with db() as con:
        rows = con.execute('SELECT id,username,display_name,role,active,created_at FROM task_users ORDER BY active DESC,display_name').fetchall()
    return [dict(r) for r in rows]

@app.post('/api/tasks/users')
async def tasks_create_user(request: Request):
    user = actor(request); require_admin(user); body = await request.json()
    username = str(body.get('username','')).strip().lower(); display_name = str(body.get('display_name','')).strip()
    password = str(body.get('password','')); role = body.get('role','member')
    if not username or not display_name or len(password)<10 or role not in ('admin','member'):
        raise HTTPException(422,'Completa nombre, usuario, contraseña de 10 caracteres y rol válido.')
    user_id = str(uuid.uuid4())
    try:
        with db() as con:
            con.execute('INSERT INTO task_users(id,username,display_name,password_hash,role,created_at) VALUES(?,?,?,?,?,?)',
                (user_id,username,display_name,password_hash(password),role,now()))
    except sqlite3.IntegrityError: raise HTTPException(409,'Ese usuario ya existe.')
    return {'id':user_id,'username':username,'display_name':display_name,'role':role,'active':1}

@app.patch('/api/tasks/users/{user_id}')
async def tasks_update_user(user_id: str, request: Request):
    user=actor(request); require_admin(user); body=await request.json()
    active=1 if body.get('active',True) else 0; role=body.get('role','member')
    if role not in ('admin','member'): raise HTTPException(422,'Rol no válido.')
    with db() as con:
        cur=con.execute('UPDATE task_users SET active=?,role=? WHERE id=?',(active,role,user_id))
        if not cur.rowcount: raise HTTPException(404,'Responsable no encontrado.')
        if user_id==user['id'] and not active: raise HTTPException(422,'No puedes desactivar tu propia cuenta.')
    return {'ok':True}

@app.get('/api/tasks')
def tasks_list(request: Request, view: str='all', status: str='', priority: str='', assignee: str='', client: str='', search: str=''):
    user=actor(request); clauses=[]; values=[]
    if view=='mine': clauses.append('t.assignee_id=?'); values.append(user['id'])
    elif view=='overdue': clauses.append("t.due_date < date('now','localtime') AND t.status!='terminado'")
    elif view=='completed': clauses.append("t.status='terminado'")
    if status: clauses.append('t.status=?'); values.append(status)
    if priority: clauses.append('t.priority=?'); values.append(priority)
    if assignee: clauses.append('t.assignee_id=?'); values.append(assignee)
    if client: clauses.append('t.client_id=?'); values.append(client)
    if search: clauses.append('(t.title LIKE ? OR t.description LIKE ? OR c.name LIKE ?)'); values.extend([f'%{search}%']*3)
    where=(' WHERE '+' AND '.join(clauses)) if clauses else ''
    with db() as con:
        rows=con.execute(f"""SELECT t.*,a.display_name AS assignee_name,creator.display_name AS creator_name,
            c.name AS client_name,(SELECT COUNT(*) FROM task_subtasks s WHERE s.task_id=t.id) AS subtask_total,
            (SELECT COUNT(*) FROM task_subtasks s WHERE s.task_id=t.id AND s.is_done=1) AS subtask_done,
            (SELECT COUNT(*) FROM task_comments cm WHERE cm.task_id=t.id) AS comment_total
            FROM tasks t LEFT JOIN task_users a ON a.id=t.assignee_id JOIN task_users creator ON creator.id=t.created_by
            LEFT JOIN clients c ON c.id=t.client_id{where} ORDER BY CASE t.priority WHEN 'urgente' THEN 0 WHEN 'alta' THEN 1 WHEN 'media' THEN 2 ELSE 3 END,t.due_date IS NULL,t.due_date,t.updated_at DESC""",values).fetchall()
    return [dict(r) for r in rows]

@app.get('/api/tasks/summary')
def tasks_summary(request: Request):
    user=actor(request)
    with db() as con:
        total=con.execute("SELECT COUNT(*) FROM tasks WHERE status!='terminado'").fetchone()[0]
        mine=con.execute("SELECT COUNT(*) FROM tasks WHERE assignee_id=? AND status!='terminado'",(user['id'],)).fetchone()[0]
        overdue=con.execute("SELECT COUNT(*) FROM tasks WHERE due_date<date('now','localtime') AND status!='terminado'").fetchone()[0]
        completed=con.execute("SELECT COUNT(*) FROM tasks WHERE status='terminado'").fetchone()[0]
        today=con.execute("SELECT COUNT(*) FROM tasks WHERE due_date=date('now','localtime') AND status!='terminado'").fetchone()[0]
    return {'open':total,'mine':mine,'overdue':overdue,'completed':completed,'today':today}

@app.post('/api/tasks')
async def tasks_create(request: Request):
    user=actor(request); body=await request.json(); title=str(body.get('title','')).strip()
    priority=body.get('priority','media'); status=body.get('status','pendiente'); client_id=body.get('client_id') or None; assignee_id=body.get('assignee_id') or None
    if not title: raise HTTPException(422,'El título es obligatorio.')
    if priority not in ('baja','media','alta','urgente') or status not in ('pendiente','en_proceso','en_revision','terminado'): raise HTTPException(422,'Prioridad o estado no válido.')
    task_id=str(uuid.uuid4()); stamp=now(); due=body.get('due_date') or None
    with db() as con:
        if client_id and not con.execute('SELECT id FROM clients WHERE id=? AND active=1',(client_id,)).fetchone(): raise HTTPException(404,'Cliente no encontrado.')
        if assignee_id and not con.execute('SELECT id FROM task_users WHERE id=? AND active=1',(assignee_id,)).fetchone(): raise HTTPException(404,'Responsable no encontrado.')
        con.execute('INSERT INTO tasks(id,title,description,client_id,assignee_id,due_date,priority,status,created_by,updated_by,created_at,updated_at,completed_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)',
            (task_id,title,str(body.get('description','')).strip(),client_id,assignee_id,due,priority,status,user['id'],user['id'],stamp,stamp,stamp if status=='terminado' else None))
        event(con,task_id,user['id'],'creada',{'title':title})
    return {'id':task_id}

@app.get('/api/tasks/{task_id}')
def tasks_detail(task_id: str, request: Request):
    actor(request)
    with db() as con:
        task=con.execute("""SELECT t.*,a.display_name AS assignee_name,creator.display_name AS creator_name,c.name AS client_name
            FROM tasks t LEFT JOIN task_users a ON a.id=t.assignee_id JOIN task_users creator ON creator.id=t.created_by
            LEFT JOIN clients c ON c.id=t.client_id WHERE t.id=?""",(task_id,)).fetchone()
        if not task: raise HTTPException(404,'Pendiente no encontrado.')
        subtasks=[dict(r) for r in con.execute('SELECT s.*,u.display_name AS updated_by_name FROM task_subtasks s JOIN task_users u ON u.id=s.updated_by WHERE s.task_id=? ORDER BY s.position,s.rowid',(task_id,)).fetchall()]
        comments=[dict(r) for r in con.execute('SELECT c.*,u.display_name AS user_name FROM task_comments c JOIN task_users u ON u.id=c.user_id WHERE c.task_id=? ORDER BY c.created_at',(task_id,)).fetchall()]
        history=[dict(r) for r in con.execute('SELECT e.action,e.details_json,e.created_at,u.display_name AS user_name FROM task_events e JOIN task_users u ON u.id=e.user_id WHERE e.task_id=? ORDER BY e.created_at DESC',(task_id,)).fetchall()]
    result=dict(task); result['subtasks']=subtasks; result['comments']=comments; result['history']=[{**h,'details':json.loads(h.pop('details_json'))} for h in history]
    return result

@app.patch('/api/tasks/{task_id}')
async def tasks_update(task_id: str, request: Request):
    user=actor(request); body=await request.json()
    allowed={'title','description','client_id','assignee_id','due_date','priority','status'}
    with db() as con:
        old=con.execute('SELECT * FROM tasks WHERE id=?',(task_id,)).fetchone()
        if not old: raise HTTPException(404,'Pendiente no encontrado.')
        if body.get('updated_at') and body['updated_at'] != old['updated_at']:
            raise HTTPException(409,'Este pendiente cambió en otra computadora. Recarga sus datos antes de guardar.')
        data={k:body[k] for k in allowed if k in body}
        if 'title' in data and not str(data['title']).strip(): raise HTTPException(422,'El título no puede quedar vacío.')
        if 'priority' in data and data['priority'] not in ('baja','media','alta','urgente'): raise HTTPException(422,'Prioridad no válida.')
        if 'status' in data and data['status'] not in ('pendiente','en_proceso','en_revision','terminado'): raise HTTPException(422,'Estado no válido.')
        for field,table in (('client_id','clients'),('assignee_id','task_users')):
            if field in data and data[field] is not None and not con.execute(f'SELECT id FROM {table} WHERE id=? AND active=1',(data[field],)).fetchone(): raise HTTPException(404,'Cliente o responsable no encontrado.')
        new={k:(data[k] if data[k] is not None else None) for k in data}
        new['title']=str(new.get('title',old['title'])).strip(); new['description']=str(new.get('description',old['description'] or '')).strip()
        new['client_id']=new.get('client_id',old['client_id']); new['assignee_id']=new.get('assignee_id',old['assignee_id']); new['due_date']=new.get('due_date',old['due_date'])
        new['priority']=new.get('priority',old['priority']); new['status']=new.get('status',old['status']); stamp=now()
        completed=stamp if new['status']=='terminado' and old['status']!='terminado' else (None if new['status']!='terminado' else old['completed_at'])
        con.execute('UPDATE tasks SET title=?,description=?,client_id=?,assignee_id=?,due_date=?,priority=?,status=?,updated_by=?,updated_at=?,completed_at=? WHERE id=?',
            (new['title'],new['description'],new['client_id'],new['assignee_id'],new['due_date'],new['priority'],new['status'],user['id'],stamp,completed,task_id))
        changed={k:{'antes':old[k],'después':v} for k,v in new.items() if old[k]!=v}
        if changed: event(con,task_id,user['id'],'actualizada',changed)
    return {'ok':True}

@app.post('/api/tasks/{task_id}/subtasks')
async def tasks_add_subtask(task_id: str, request: Request):
    user=actor(request); body=await request.json(); title=str(body.get('title','')).strip()
    if not title: raise HTTPException(422,'Escribe el nombre de la subtarea.')
    sub_id=str(uuid.uuid4())
    with db() as con:
        if not con.execute('SELECT id FROM tasks WHERE id=?',(task_id,)).fetchone(): raise HTTPException(404,'Pendiente no encontrado.')
        pos=con.execute('SELECT COALESCE(MAX(position),-1)+1 FROM task_subtasks WHERE task_id=?',(task_id,)).fetchone()[0]
        con.execute('INSERT INTO task_subtasks(id,task_id,title,position,updated_by,updated_at) VALUES(?,?,?,?,?,?)',(sub_id,task_id,title,pos,user['id'],now()))
        event(con,task_id,user['id'],'subtarea agregada',{'title':title})
    return {'id':sub_id}

@app.patch('/api/tasks/{task_id}/subtasks/{subtask_id}')
async def tasks_update_subtask(task_id: str, subtask_id: str, request: Request):
    user=actor(request); body=await request.json()
    with db() as con:
        row=con.execute('SELECT * FROM task_subtasks WHERE id=? AND task_id=?',(subtask_id,task_id)).fetchone()
        if not row: raise HTTPException(404,'Subtarea no encontrada.')
        title=str(body.get('title',row['title'])).strip(); done=1 if body.get('is_done',bool(row['is_done'])) else 0
        if not title: raise HTTPException(422,'La subtarea necesita un nombre.')
        con.execute('UPDATE task_subtasks SET title=?,is_done=?,updated_by=?,updated_at=? WHERE id=?',(title,done,user['id'],now(),subtask_id))
        if title!=row['title'] or done!=row['is_done']: event(con,task_id,user['id'],'subtarea actualizada',{'title':title,'terminada':bool(done)})
    return {'ok':True}

@app.post('/api/tasks/{task_id}/comments')
async def tasks_comment(task_id: str, request: Request):
    user=actor(request); body=await request.json(); text=str(body.get('body','')).strip()
    if not text: raise HTTPException(422,'Escribe un comentario.')
    comment_id=str(uuid.uuid4()); stamp=now()
    with db() as con:
        if not con.execute('SELECT id FROM tasks WHERE id=?',(task_id,)).fetchone(): raise HTTPException(404,'Pendiente no encontrado.')
        con.execute('INSERT INTO task_comments(id,task_id,user_id,body,created_at) VALUES(?,?,?,?,?)',(comment_id,task_id,user['id'],text,stamp))
        event(con,task_id,user['id'],'comentó',{})
    return {'id':comment_id,'created_at':stamp}
