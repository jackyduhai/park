<?php

namespace App\Http\Controllers\Api\Admin;

use App\Models\Admin;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Hash;
use Illuminate\Validation\Rule;
use Illuminate\Support\Facades\Validator;

class AdminController extends AdminBaseController
{
    /**
     * 获取管理员列表
     */
    public function index(Request $request)
    {
        $page = $request->input('page', 1);
        $pageSize = $request->input('pageSize', 10);
        $keyword = $request->input('keyword');
        $role = $request->input('role');
        $status = $request->input('status');

        $query = Admin::query();

        // 关键词搜索
        if ($keyword) {
            $query->where('username', 'like', "%{$keyword}%");
        }

        // 角色筛选
        if ($role !== null && $role !== '') {
            $query->where('role', $role);
        }

        // 状态筛选
        if ($status !== null && $status !== '') {
            $query->where('status', $status);
        }

        $total = $query->count();
        $admins = $query->orderByDesc('created_at')
                       ->offset(($page - 1) * $pageSize)
                       ->limit($pageSize)
                       ->get(['id', 'username', 'role', 'status', 'last_login_at', 'created_at']);

        // 格式化数据
        $list = $admins->map(function ($admin) {
            return [
                'id' => $admin->id,
                'username' => $admin->username,
                'role' => $admin->role,
                'role_name' => $admin->role_name,
                'status' => $admin->status,
                'status_name' => $admin->status_name,
                'last_login_at' => $admin->last_login_at ? $admin->last_login_at->format('Y-m-d H:i:s') : null,
                'created_at' => $admin->created_at->format('Y-m-d H:i:s'),
            ];
        });

        return $this->paginate($list, $total, $page, $pageSize);
    }

    /**
     * 获取单个管理员详情
     */
    public function show($id)
    {
        $admin = Admin::find($id);
        if (! $admin) {
            return $this->error('管理员不存在', 404);
        }

        return $this->success([
            'id' => $admin->id,
            'username' => $admin->username,
            'role' => $admin->role,
            'role_name' => $admin->role_name,
            'status' => $admin->status,
            'status_name' => $admin->status_name,
            'last_login_at' => $admin->last_login_at ? $admin->last_login_at->format('Y-m-d H:i:s') : null,
            'last_login_ip' => $admin->last_login_ip,
            'created_at' => $admin->created_at->format('Y-m-d H:i:s'),
        ]);
    }

    /**
     * 创建管理员
     */
    public function store(Request $request)
    {
        // 检查权限：只有超级管理员可以创建管理员
        if (!$this->getAdminUser() || !$this->getAdminUser()->isSuperAdmin()) {
            return $this->error('无权操作，仅超级管理员可以创建管理员账户', 403);
        }

        $validator = Validator::make($request->all(), [
            'username' => 'required|string|min:3|max:32|unique:admins,username',
            'password' => 'required|string|min:6|max:32',
            'role' => 'required|in:0,1',
            'status' => 'required|in:0,1',
        ], [
            'username.required' => '用户名不能为空',
            'username.min' => '用户名至少3个字符',
            'username.max' => '用户名最多32个字符',
            'username.unique' => '用户名已存在',
            'password.required' => '密码不能为空',
            'password.min' => '密码至少6个字符',
            'password.max' => '密码最多32个字符',
            'role.required' => '角色不能为空',
            'role.in' => '角色参数不正确',
            'status.required' => '状态不能为空',
            'status.in' => '状态参数不正确',
        ]);

        if ($validator->fails()) {
            return $this->error($validator->errors()->first(), 422);
        }

        $admin = Admin::create([
            'username' => $request->input('username'),
            'password_hash' => bcrypt($request->input('password')),
            'role' => $request->input('role'),
            'status' => $request->input('status'),
        ]);

        return $this->success([
            'id' => $admin->id,
            'username' => $admin->username,
        ], '管理员创建成功');
    }

    /**
     * 更新管理员
     */
    public function update(Request $request, $id)
    {
        $admin = Admin::find($id);
        if (!$admin) {
            return $this->error('管理员不存在', 404);
        }

        $currentAdmin = $this->getAdminUser();
        
        // 检查权限：只能修改自己或超级管理员修改其他管理员
        if ($currentAdmin->id != $id && !$currentAdmin->isSuperAdmin()) {
            return $this->error('无权操作，只能修改自己的账户或需要超级管理员权限', 403);
        }

        // 非超级管理员不能修改角色和状态
        if (!$currentAdmin->isSuperAdmin()) {
            $request->request->remove('role');
            $request->request->remove('status');
        }

        $validator = Validator::make($request->all(), [
            'password' => 'nullable|string|min:6|max:32',
            'role' => [Rule::requiredIf(fn () => $currentAdmin->isSuperAdmin()), 'in:0,1'],
            'status' => [Rule::requiredIf(fn () => $currentAdmin->isSuperAdmin()), 'in:0,1'],
        ], [
            'password.min' => '密码至少6个字符',
            'password.max' => '密码最多32个字符',
            'role.in' => '角色参数不正确',
            'status.in' => '状态参数不正确',
        ]);

        if ($validator->fails()) {
            return $this->error($validator->errors()->first(), 422);
        }

        // 超级管理员不能修改自己的角色
        if ($currentAdmin->isSuperAdmin() && $admin->isSuperAdmin() && $request->has('role') && $request->input('role') != 0) {
            return $this->error('超级管理员不能修改自己的角色', 403);
        }

        $updateData = [];

        if ($request->has('password') && $request->input('password')) {
            $updateData['password_hash'] = bcrypt($request->input('password'));
        }

        if ($currentAdmin->isSuperAdmin()) {
            if ($request->has('role')) {
                $updateData['role'] = $request->input('role');
            }
            if ($request->has('status')) {
                $updateData['status'] = $request->input('status');
            }
        }

        $admin->update($updateData);

        return $this->success([
            'id' => $admin->id,
            'username' => $admin->username,
        ], '管理员信息更新成功');
    }

    /**
     * 删除管理员
     */
    public function destroy($id)
    {
        // 检查权限：只有超级管理员可以删除管理员
        if (!$this->getAdminUser() || !$this->getAdminUser()->isSuperAdmin()) {
            return $this->error('无权操作，仅超级管理员可以删除管理员账户', 403);
        }

        $admin = Admin::find($id);
        if (!$admin) {
            return $this->error('管理员不存在', 404);
        }

        // 不能删除自己
        if ($this->getAdminId() == $id) {
            return $this->error('不能删除当前登录账户', 400);
        }

        // 不能删除超级管理员
        if ($admin->isSuperAdmin()) {
            return $this->error('不能删除超级管理员账户', 400);
        }

        $admin->delete();

        return $this->success(null, '管理员删除成功');
    }

    /**
     * 获取当前登录管理员信息
     */
    public function getCurrentAdmin()
    {
        $admin = $this->getAdminUser();
        if (! $admin) {
            return $this->error('未登录', 401);
        }

        return $this->success([
            'id' => $admin->id,
            'username' => $admin->username,
            'role' => $admin->role,
            'role_name' => $admin->role_name,
            'status' => $admin->status,
            'status_name' => $admin->status_name,
            'last_login_at' => $admin->last_login_at ? $admin->last_login_at->format('Y-m-d H:i:s') : null,
        ]);
    }

    /**
     * 修改当前管理员密码
     */
    public function changePassword(Request $request)
    {
        $admin = $this->getAdminUser();
        if (!$admin) {
            return $this->error('未登录', 401);
        }

        $validator = Validator::make($request->all(), [
            'old_password' => 'required|string',
            'new_password' => 'required|string|min:6|max:32',
        ], [
            'old_password.required' => '原密码不能为空',
            'new_password.required' => '新密码不能为空',
            'new_password.min' => '新密码至少6个字符',
            'new_password.max' => '新密码最多32个字符',
        ]);

        if ($validator->fails()) {
            return $this->error($validator->errors()->first(), 422);
        }

        // 验证原密码
        if (!Hash::check($request->input('old_password'), $admin->password_hash)) {
            return $this->error('原密码不正确', 400);
        }

        $admin->update([
            'password_hash' => bcrypt($request->input('new_password')),
        ]);

        return $this->success(null, '密码修改成功');
    }
}
