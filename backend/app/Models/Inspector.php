<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Foundation\Auth\User as Authenticatable;
use Laravel\Sanctum\HasApiTokens;

class Inspector extends Authenticatable
{
    use HasFactory, HasApiTokens;

    protected $primaryKey = 'inspector_id';
    public $incrementing = false;
    protected $keyType = 'string';

    protected $fillable = [
        'inspector_id',
        'name',
        'phone',
        'password_hash',
        'status',
        'assignment_mode',
        'assigned_areas',
        'assigned_spaces',
        'last_login_at',
        'avatar_url',
        'must_change_password',
    ];

    /**
     * 应隐藏的属性 - 保护敏感字段
     */
    protected $hidden = [
        'password_hash',
        'remember_token',
    ];

    protected $casts = [
        'assigned_areas' => 'array',
        'assigned_spaces' => 'array',
        'last_login_at' => 'datetime',
        'must_change_password' => 'boolean',
        'created_at' => 'datetime',
        'updated_at' => 'datetime',
    ];

    /**
     * 关联巡检记录
     */
    public function inspections(): HasMany
    {
        return $this->hasMany(Inspection::class, 'inspector_id', 'inspector_id');
    }

    /**
     * 关联异常上报
     */
    public function reports(): HasMany
    {
        return $this->hasMany(Report::class, 'inspector_id', 'inspector_id');
    }

    /**
     * 获取认证密码
     * Laravel认证系统使用
     */
    public function getAuthPassword(): string
    {
        return $this->password_hash;
    }

    /**
     * 验证密码
     */
    public function validatePassword(string $password): bool
    {
        return password_verify($password, $this->password_hash);
    }

    /**
     * 设置密码 - Laravel自动Hash
     */
    public function setPasswordAttribute($value)
    {
        $this->attributes['password_hash'] = bcrypt($value);
    }

    /**
     * 获取完整头像URL
     * 自动适应本地开发和生产环境
     */
    public function getAvatarUrlAttribute($value): ?string
    {
        if (empty($value)) {
            return null;
        }
        
        // 如果已经是完整URL，直接返回
        if (str_starts_with($value, 'http://') || str_starts_with($value, 'https://')) {
            return $value;
        }
        
        // 动态获取当前请求的基础URL
        // 优先使用当前请求的 scheme 和 host，确保在多域名/多环境部署时自动适应
        if (request()->hasHeader('host')) {
            $scheme = request()->getScheme();
            $host = request()->getHost();
            $port = request()->getPort();
            
            $baseUrl = $scheme . '://' . $host;
            // 如果不是默认端口，添加端口
            if ($port && !in_array($port, [80, 443])) {
                $baseUrl .= ':' . $port;
            }
        } else {
            // 回退到配置中的APP_URL
            $baseUrl = config('app.url', 'http://localhost');
        }
        
        return rtrim($baseUrl, '/') . '/' . ltrim($value, '/');
    }
}
