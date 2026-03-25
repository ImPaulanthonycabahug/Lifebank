<?php
/**
 * branches.php — serves the canonical branch list as JSON.
 * Both the frontend (script.js) and Python AI agent should prefer
 * fetching from this endpoint rather than maintaining their own copy.
 */
header("Content-Type: application/json; charset=UTF-8");
header("Access-Control-Allow-Origin: *");
header("Cache-Control: public, max-age=300");

$branches = [
    ["name"=>"LifeBank City Office",           "lat"=>10.6961,"lng"=>122.5691,"phone"=>"+63 33 123-4567","hours"=>"7:00 AM – 9:00 PM","address"=>"Quezon St, Iloilo City"],
    ["name"=>"LifeBank Foundation Central",    "lat"=>10.6917,"lng"=>122.5689,"phone"=>"+63 33 123-4568","hours"=>"24/7","address"=>"Founders Ave, Iloilo City"],
    ["name"=>"LifeBank Center (Sta. Barbara)", "lat"=>10.8322,"lng"=>122.5254,"phone"=>"+63 33 123-4569","hours"=>"7:00 AM – 6:00 PM","address"=>"Sta. Barbara, Iloilo"],
    ["name"=>"LifeBank Maasin Branch",         "lat"=>10.8914,"lng"=>122.4359,"phone"=>"+63 33 123-4570","hours"=>"8:00 AM – 5:00 PM","address"=>"Maasin, Iloilo"],
    ["name"=>"LifeBank Oton Branch",           "lat"=>10.6860,"lng"=>122.4962,"phone"=>"+63 33 123-4571","hours"=>"7:00 AM – 7:00 PM","address"=>"Oton, Iloilo"],
];
echo json_encode(["success"=>true,"branches"=>$branches]);