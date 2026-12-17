<?php

namespace App\Console\Commands;

use App\Models\Customer;
use Illuminate\Console\Command;

class SetCustomerDefaultPassword extends Command
{
    protected $signature = 'customer:set-default-password';
    protected $description = '为没有密码的客户生成随机初始密码（不再使用手机号后6位等可猜测口令）';

    public function handle()
    {
        $customers = Customer::whereNull('password')->orWhere('password', '')->get();

        if ($customers->isEmpty()) {
            $this->info('所有客户已有密码，无需设置');
            return 0;
        }

        $count = 0;
        foreach ($customers as $customer) {
            $defaultPassword = $this->generateRandomPassword(8);
            $customer->password = $defaultPassword;
            // 要求客户首次登录后修改密码
            if (array_key_exists('must_change_password', $customer->getAttributes()) || $customer->isFillable('must_change_password')) {
                $customer->must_change_password = true;
            }
            $customer->save();
            $this->info("客户 {$customer->name}({$customer->phone}) 初始密码: {$defaultPassword}");
            $count++;
        }

        $this->info("共为 {$count} 个客户设置了随机初始密码，请线下告知客户并要求其尽快修改");
        return 0;
    }

    /**
     * 生成随机初始密码（大写+小写+数字，避开易混淆字符）
     */
    private function generateRandomPassword(int $length = 8): string
    {
        $upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
        $lower = 'abcdefghijkmnpqrstuvwxyz';
        $digits = '23456789';
        $all = $upper . $lower . $digits;

        $password = $upper[random_int(0, strlen($upper) - 1)]
            . $lower[random_int(0, strlen($lower) - 1)]
            . $digits[random_int(0, strlen($digits) - 1)];

        for ($i = 3; $i < $length; $i++) {
            $password .= $all[random_int(0, strlen($all) - 1)];
        }

        return str_shuffle($password);
    }
}
