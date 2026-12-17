<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Foundation\Auth\User as Authenticatable;
use Illuminate\Notifications\Notifiable;
use Laravel\Sanctum\HasApiTokens;

class Admin extends Authenticatable
{
    use HasApiTokens, HasFactory, Notifiable;

    protected $table = 'admins';

    protected $fillable = [
        'username',
        'password_hash',
        'role',
        'status',
        'last_login_at',
        'last_login_ip',
    ];

    protected $hidden = [
        'password_hash',
        'remember_token',
    ];

    protected $casts = [
        'last_login_at' => 'datetime',
        'status' => 'integer',
        'role' => 'integer',
        'created_at' => 'datetime',
        'updated_at' => 'datetime',
    ];

    /**
     * 用于Laravel Auth的密码字段
     */
    public function getAuthPassword()
    {
        return $this->password_hash;
    }

    /**
     * 设置密码
     */
    public function setPasswordAttribute($value)
    {
        $this->attributes['password_hash'] = bcrypt($value);
    }

    /**
     * 检查是否为超级管理员
     */
    public function isSuperAdmin(): bool
    {
        return $this->role === 0;
    }

    /**
     * 检查账户是否启用
     */
    public function isEnabled(): bool
    {
        return $this->status === 1;
    }

    /**
     * 角色名称
     */
    public function getRoleNameAttribute(): string
    {
        return $this->role === 0 ? '超级管理员' : '普通管理员';
    }

    /**
     * 状态名称
     */
    public function getStatusNameAttribute(): string
    {
        return $this->status === 1 ? '启用' : '禁用';
    }
}
