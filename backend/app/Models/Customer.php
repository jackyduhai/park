<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Foundation\Auth\User as Authenticatable;
use Illuminate\Support\Facades\Hash;
use Laravel\Sanctum\HasApiTokens;

class Customer extends Authenticatable
{
    use HasFactory, HasApiTokens;

    protected $primaryKey = 'customer_id';
    public $incrementing = false;
    protected $keyType = 'string';

    protected $fillable = [
        'customer_id',
        'name',
        'phone',
        'openid',
        'password',
        'must_change_password',
    ];

    /**
     * 应隐藏的属性 - 保护敏感字段
     */
    protected $hidden = [
        'openid',
        'password',
        'remember_token',
    ];

    protected $casts = [
        'must_change_password' => 'boolean',
        'created_at' => 'datetime',
        'updated_at' => 'datetime',
    ];

    /**
     * 设置密码（自动哈希）
     */
    public function setPasswordAttribute(?string $value): void
    {
        if ($value) {
            $this->attributes['password'] = Hash::make($value);
        }
    }

    /**
     * 验证密码
     */
    public function validatePassword(string $password): bool
    {
        if (empty($this->password)) {
            return false;
        }
        return Hash::check($password, $this->password);
    }

    /**
     * 关联车辆
     */
    public function vehicles(): HasMany
    {
        return $this->hasMany(Vehicle::class, 'customer_id', 'customer_id');
    }

    /**
     * 关联租赁
     */
    public function leases(): HasMany
    {
        return $this->hasMany(SpaceLease::class, 'customer_id', 'customer_id');
    }

    /**
     * 关联消息
     */
    public function messages(): HasMany
    {
        return $this->hasMany(Message::class, 'customer_id', 'customer_id');
    }
}
