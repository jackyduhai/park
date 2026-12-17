<?php

use Illuminate\Support\Facades\Route;

/*
|--------------------------------------------------------------------------
| Web Routes
|--------------------------------------------------------------------------
|
| Here is where you can register web routes for your application. These
| routes are loaded by the RouteServiceProvider and all of them will
| be assigned to the "web" middleware group. Make something great!
|
*/

Route::get('/', function () {
    return view('welcome');
});

// 管理后台页面路由
Route::get('/admin', function () {
    return redirect('/admin/index.html');
});

Route::get('/admin/index.html', function () {
    return file_get_contents(public_path('admin/index.html'));
});
