# app.py
import os
from datetime import datetime, timedelta
from typing import Optional
from passlib.context import CryptContext
from fastapi import FastAPI, Depends, HTTPException, status, Body
from fastapi.security import OAuth2PasswordBearer, OAuth2PasswordRequestForm
from pydantic import BaseModel, EmailStr
from jose import jwt, JWTError
from passlib.context import CryptContext
from sqlalchemy import Column, Integer, String, Boolean, create_engine
from sqlalchemy.orm import sessionmaker, declarative_base

# -----------------------
# CONFIG (use env vars in prod)
# -----------------------
SECRET_KEY = os.environ.get("SECRET_KEY", "hackathon-secret-key-please-change")
ALGORITHM = "HS256"
ACCESS_TOKEN_EXPIRE_MINUTES = int(os.environ.get("ACCESS_TOKEN_EXPIRE_MINUTES", 60))
RESET_TOKEN_EXPIRE_MINUTES = int(os.environ.get("RESET_TOKEN_EXPIRE_MINUTES", 15))

# -----------------------
# DB (sqlite single-file)
# -----------------------
SQLALCHEMY_DATABASE_URL = os.environ.get("DATABASE_URL", "sqlite:///./hackathon_auth.db")
engine = create_engine(SQLALCHEMY_DATABASE_URL, connect_args={"check_same_thread": False})
SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False)
Base = declarative_base()

# -----------------------
# MODELS
# -----------------------
class User(Base):
    __tablename__ = "users"
    id = Column(Integer, primary_key=True, index=True)
    email = Column(String, unique=True, index=True, nullable=False)
    hashed_password = Column(String, nullable=False)
    is_active = Column(Boolean, default=True)

Base.metadata.create_all(bind=engine)
from fastapi.middleware.cors import CORSMiddleware
app = FastAPI(title="Hackathon Auth")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# -----------------------
# AUTH UTIL
# -----------------------
pwd_ctx = CryptContext(schemes=["argon2"], deprecated="auto")
oauth2_scheme = OAuth2PasswordBearer(tokenUrl="/token")

def hash_password(pw: str) -> str:
    return pwd_ctx.hash(pw)

def verify_password(plain: str, hashed: str) -> bool:
    return pwd_ctx.verify(plain, hashed)

def create_token(subject: str, expires_minutes: int, token_type: str = "access") -> str:
    expire = datetime.utcnow() + timedelta(minutes=expires_minutes)
    to_encode = {"exp": expire, "sub": str(subject), "type": token_type}
    return jwt.encode(to_encode, SECRET_KEY, algorithm=ALGORITHM)

def decode_token(token: str, expected_type: Optional[str] = None) -> dict:
    try:
        data = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
    except JWTError:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid or expired token")
    token_type = data.get("type")
    if expected_type and token_type != expected_type:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid token purpose")
    return data

# -----------------------
# Pydantic schemas
# -----------------------
class UserCreate(BaseModel):
    email: EmailStr
    password: str

class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"

class UserOut(BaseModel):
    id: int
    email: EmailStr
    is_active: bool
    class Config:
        orm_mode = True

class ForgotPasswordRequest(BaseModel):
    email: EmailStr

class ResetPasswordRequest(BaseModel):
    token: str
    new_password: str

class ChangePasswordRequest(BaseModel):
    current_password: str
    new_password: str

# -----------------------
# DB dependency
# -----------------------
def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()

# -----------------------
# Simple "send email" (hackathon) - replace with real mailer in prod
# -----------------------
def send_reset_email(recipient_email: str, reset_token: str):
    reset_link = f"http://localhost:8000/reset-password?token={reset_token}"
    # For hackathon just print the link — in prod send via SMTP / service
    print(f"[FAKE EMAIL] Password reset link for {recipient_email}:\n{reset_link}")

# -----------------------
# FastAPI app & routes
# -----------------------


# Register
@app.post("/register", response_model=UserOut)
def register(payload: UserCreate, db=Depends(get_db)):
    existing = db.query(User).filter(User.email == payload.email).first()
    if existing:
        raise HTTPException(status_code=400, detail="Email already registered")
    user = User(email=payload.email, hashed_password=hash_password(payload.password))
    db.add(user)
    db.commit()
    db.refresh(user)
    return user

# Login -> token
@app.post("/token", response_model=TokenResponse)
def login(form_data: OAuth2PasswordRequestForm = Depends(), db=Depends(get_db)):
    user = db.query(User).filter(User.email == form_data.username).first()
    if not user or not verify_password(form_data.password, user.hashed_password):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Incorrect credentials",
                            headers={"WWW-Authenticate": "Bearer"})
    access_token = create_token(subject=user.email, expires_minutes=ACCESS_TOKEN_EXPIRE_MINUTES, token_type="access")
    return {"access_token": access_token, "token_type": "bearer"}

# Protected dependency
def get_current_user(token: str = Depends(oauth2_scheme), db=Depends(get_db)):
    data = decode_token(token, expected_type="access")
    email = data.get("sub")
    user = db.query(User).filter(User.email == email).first()
    if not user:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="User not found")
    return user

# Me
@app.get("/me", response_model=UserOut)
def me(current_user=Depends(get_current_user)):
    return current_user

# Forgot password -> generate reset token and "email" it (prints in console)
@app.post("/forgot-password")
def forgot_password(payload: ForgotPasswordRequest, db=Depends(get_db)):
    user = db.query(User).filter(User.email == payload.email).first()
    # always return 200 for security reasons (don't reveal whether email exists)
    if user:
        reset_token = create_token(subject=user.email, expires_minutes=RESET_TOKEN_EXPIRE_MINUTES, token_type="reset")
        send_reset_email(user.email, reset_token)
        # For hackathon convenience we'll also return token in response (remove in prod)
        return {"msg": "If that email exists, a reset link was sent.", "reset_token_for_dev": reset_token}
    return {"msg": "If that email exists, a reset link was sent."}

# Reset password using token
@app.post("/reset-password")
def reset_password(payload: ResetPasswordRequest, db=Depends(get_db)):
    data = decode_token(payload.token, expected_type="reset")
    email = data.get("sub")
    user = db.query(User).filter(User.email == email).first()
    if not user:
        raise HTTPException(status_code=400, detail="Invalid token data")
    user.hashed_password = hash_password(payload.new_password)
    db.add(user)
    db.commit()
    return {"msg": "Password reset successful"}

# Change password (authenticated)
@app.post("/change-password")
def change_password(payload: ChangePasswordRequest, current_user=Depends(get_current_user), db=Depends(get_db)):
    user = db.query(User).filter(User.id == current_user.id).first()
    if not verify_password(payload.current_password, user.hashed_password):
        raise HTTPException(status_code=400, detail="Current password is incorrect")
    user.hashed_password = hash_password(payload.new_password)
    db.add(user)
    db.commit()
    return {"msg": "Password changed successfully"}
