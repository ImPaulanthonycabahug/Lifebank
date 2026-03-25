<?php
ob_start();
if (session_status() === PHP_SESSION_NONE) session_start();
header("Content-Type: application/json; charset=UTF-8");
$origin = $_SERVER['HTTP_ORIGIN'] ?? '';
$allowed = ['http://localhost','http://127.0.0.1'];
if (in_array($origin, $allowed)) header("Access-Control-Allow-Origin: $origin");
header("Access-Control-Allow-Methods: POST, OPTIONS");
header("Access-Control-Allow-Headers: Content-Type, Accept");
header("Access-Control-Allow-Credentials: true");
if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') { http_response_code(200); ob_end_clean(); exit; }
if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    http_response_code(405); echo json_encode(["success"=>false,"message"=>"Method not allowed."]); ob_end_flush(); exit;
}
$submitted = trim($_POST['csrf_token'] ?? '');
if (empty($_SESSION['csrf_token']) || !hash_equals($_SESSION['csrf_token'], $submitted)) {
    http_response_code(403); echo json_encode(["success"=>false,"message"=>"Invalid request token."]); ob_end_flush(); exit;
}
$host   = getenv('DB_HOST') ?: '127.0.0.1';
$db     = getenv('DB_NAME') ?: 'life_bank';
$dbuser = getenv('DB_USER') ?: 'root';
$dbpass = getenv('DB_PASS') ?: '';
try {
    $conn = new mysqli($host, $dbuser, $dbpass, $db);
    if ($conn->connect_error) throw new Exception("DB error.");
    $emp_id   = trim($_POST['employee_id'] ?? '');
    $password = trim($_POST['password']    ?? '');
    if (!$emp_id || !$password) {
        echo json_encode(["success"=>false,"message"=>"Enter Employee ID and Access Key."]);
        ob_end_flush(); exit;
    }
    $stmt = $conn->prepare("SELECT id, password_hash FROM users WHERE employee_id = ?");
    $stmt->bind_param("s", $emp_id);
    $stmt->execute();
    $row = $stmt->get_result()->fetch_assoc();
    if ($row && password_verify($password, $row['password_hash'])) {
        session_regenerate_id(true);
        $_SESSION['authenticated'] = true;
        $_SESSION['employee_id']   = $emp_id;
        $_SESSION['user_id']       = $row['id'];
        $_SESSION['csrf_token']    = bin2hex(random_bytes(32));
        ob_end_clean();
        echo json_encode(["success"=>true,"message"=>"Login successful","csrf_token"=>$_SESSION['csrf_token']]);
    } else {
        echo json_encode(["success"=>false,"message"=>"Invalid Employee ID or Access Key."]);
    }
    $stmt->close(); $conn->close();
} catch (Exception $e) {
    http_response_code(500);
    error_log("login.php: ".$e->getMessage());
    echo json_encode(["success"=>false,"message"=>"Server error."]);
}
ob_end_flush();